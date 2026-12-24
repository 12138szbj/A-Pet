#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod triggers;
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};

#[cfg(target_os = "windows")]
#[repr(C)]
struct POINT {
    x: i32,
    y: i32,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct RECT {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetCursorPos(lpPoint: *mut POINT) -> i32;
    fn SystemParametersInfoW(uiAction: u32, uiParam: u32, pvParam: *mut RECT, fWinIni: u32) -> i32;
}

#[cfg(target_os = "windows")]
fn get_cursor_pos() -> Option<(i32, i32)> {
    let mut pt = POINT { x: 0, y: 0 };
    unsafe {
        if GetCursorPos(&mut pt) != 0 {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

#[cfg(target_os = "windows")]
fn get_work_area() -> Option<(i32, i32, u32, u32)> {
    const SPI_GETWORKAREA: u32 = 0x0030;
    let mut rc = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    unsafe {
        if SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut rc, 0) != 0 {
            let w = (rc.right - rc.left).max(640) as u32;
            let h = (rc.bottom - rc.top).max(480) as u32;
            return Some((rc.left, rc.top, w, h));
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
fn get_cursor_pos() -> Option<(i32, i32)> {
    None
}

#[cfg(not(target_os = "windows"))]
fn get_work_area() -> Option<(i32, i32, u32, u32)> {
    None
}

struct AppState {
    passthrough_locked: Arc<AtomicBool>,
    last_ignored: Arc<AtomicBool>,
}

#[derive(Clone, Serialize)]
struct CursorPayload {
    x: f64,
    y: f64,
}

#[tauri::command]
fn set_pet_passthrough(
    app: AppHandle,
    state: State<'_, AppState>,
    ignore: bool,
) -> Result<(), String> {
    let effective = state.passthrough_locked.load(Ordering::Relaxed) || ignore;
    let prev = state.last_ignored.swap(effective, Ordering::Relaxed);
    if prev != effective {
        if let Some(win) = app.get_webview_window("pet") {
            win.set_ignore_cursor_events(effective)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn set_passthrough_lock(
    app: AppHandle,
    state: State<'_, AppState>,
    locked: bool,
) -> Result<bool, String> {
    state.passthrough_locked.store(locked, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("pet") {
        if locked {
            state.last_ignored.store(true, Ordering::Relaxed);
            let _ = win.set_ignore_cursor_events(true);
        }
    }
    let _ = app.emit("pet-passthrough-lock", locked);
    Ok(locked)
}

#[tauri::command]
fn open_studio(app: AppHandle) -> Result<(), String> {
    if let Some(studio) = app.get_webview_window("studio") {
        let _ = studio.show();
        let _ = studio.emit("studio-shown", ());
        let _ = studio.unminimize();
        let _ = studio.set_focus();
    }
    Ok(())
}

#[tauri::command]
fn sync_pet_config(app: AppHandle, payload: Value) -> Result<(), String> {
    app.emit("pet-config-sync", payload)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn show_studio_window(app: &AppHandle) {
    if let Some(studio) = app.get_webview_window("studio") {
        let _ = studio.show();
        let _ = studio.emit("studio-shown", ());
        let _ = studio.unminimize();
        let _ = studio.set_focus();
    }
}

// A second launcher should bring back this instance, not spawn another overlay.
#[cfg(target_os = "windows")]
fn already_running() -> bool {
    use std::ptr::null;
    extern "system" {
        fn CreateMutexW(attributes: *const std::ffi::c_void, owner: i32, name: *const u16)
            -> isize;
        fn GetLastError() -> u32;
        fn FindWindowW(class: *const u16, title: *const u16) -> isize;
        fn ShowWindow(hwnd: isize, command: i32) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
    }
    let name: Vec<u16> = "Local\\A-Pet.Studio.1\0".encode_utf16().collect();
    let title: Vec<u16> = "A-Pet 1.2 · 伙伴工作台\0".encode_utf16().collect();
    unsafe {
        // Keep the mutex alive until the process exits.
        let handle = CreateMutexW(null(), 0, name.as_ptr());
        if handle == 0 || GetLastError() != 183 {
            return false;
        }
        for _ in 0..40 {
            let studio = FindWindowW(null(), title.as_ptr());
            if studio != 0 {
                ShowWindow(studio, 9);
                SetForegroundWindow(studio);
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
    true
}

// Win32 coordinates can be negative on screens above or left of the primary.
// Use one transparent surface and the same origin/scale as the cursor tracker.
#[derive(Clone, serde::Serialize, PartialEq)]
struct Display {
    id: String,
    primary: bool,
    scale: f64,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    left: i32,
    top: i32,
    width: u32,
    height: u32,
}
fn screens(app: &AppHandle) -> Vec<Display> {
    let Ok(list) = app.available_monitors() else {
        return vec![];
    };
    let first = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut v: Vec<_> = list
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let a = m.work_area();
            Display {
                id: m
                    .name()
                    .cloned()
                    .unwrap_or_else(|| format!("Display{}", i + 1)),
                primary: Some(*m.position()) == first,
                scale: m.scale_factor(),
                x: m.position().x,
                y: m.position().y,
                w: m.size().width,
                h: m.size().height,
                left: a.position.x,
                top: a.position.y,
                width: a.size.width,
                height: a.size.height,
            }
        })
        .collect();
    v.sort_by_key(|a| (!a.primary, a.x, a.y));
    v
}
#[tauri::command]
fn detect_displays(app: AppHandle) -> Vec<Display> {
    screens(&app)
}

fn fit_overlay(app: &AppHandle, displays: &[Display]) {
    if displays.is_empty() {
        return;
    }
    let x = displays.iter().map(|m| m.x).min().unwrap();
    let y = displays.iter().map(|m| m.y).min().unwrap();
    let w = displays.iter().map(|m| m.x + m.w as i32).max().unwrap() - x;
    let h = displays.iter().map(|m| m.y + m.h as i32).max().unwrap() - y;
    if let Some(pet) = app.get_webview_window("pet") {
        let _ = pet.set_position(PhysicalPosition::new(x, y));
        let _ = pet.set_size(PhysicalSize::new(w as u32, h as u32));
    }
}
fn main() {
    #[cfg(target_os = "windows")]
    if !(std::env::var_os("PETV2_TEST_ISOLATED").is_some()
        && std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_some())
        && already_running()
    {
        return;
    }

    let passthrough_locked = Arc::new(AtomicBool::new(false));
    let last_ignored = Arc::new(AtomicBool::new(true));

    let app_state = AppState {
        passthrough_locked: passthrough_locked.clone(),
        last_ignored: last_ignored.clone(),
    };

    tauri::Builder::default()
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            triggers::configure_triggers,
            detect_displays,
            set_pet_passthrough,
            set_passthrough_lock,
            open_studio,
            sync_pet_config,
            quit_app
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            let mut active_screens = screens(&handle);
            fit_overlay(&handle, &active_screens);
            if let Some(pet_win) = app.get_webview_window("pet") {
                let _ = pet_win.set_ignore_cursor_events(true);
            }

            // Studio closes to hide instead of destroying state
            if let Some(studio_win) = app.get_webview_window("studio") {
                if let (Some((_, _, ww, wh)), Ok(scale)) =
                    (get_work_area(), studio_win.scale_factor())
                {
                    let width = (ww as f64 / scale - 30.).clamp(1060., 1380.);
                    let height = (wh as f64 / scale - 52.).clamp(680., 860.);
                    let _ = studio_win.set_size(tauri::LogicalSize::new(width, height));
                    let _ = studio_win.center();
                }
                let _ = studio_win.show();
                let _ = studio_win.set_focus();
                let s_clone = studio_win.clone();
                studio_win.on_window_event(move |event| {
                    if let WindowEvent::Focused(true) = event {
                        let _ = s_clone.emit("studio-shown", ());
                    }
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = s_clone.emit("studio-hidden", ());
                        let _ = s_clone.hide();
                    }
                });
            }

            // System Tray
            let open_studio_item =
                MenuItem::with_id(app, "open_studio", "打开 3D 空间工作室", true, None::<&str>)?;
            let toggle_pet_item =
                MenuItem::with_id(app, "toggle_pet", "显示 / 隐藏桌宠", true, None::<&str>)?;
            let toggle_variant_item = MenuItem::with_id(
                app,
                "toggle_variant",
                "切换主宠配色（如有）",
                true,
                None::<&str>,
            )?;
            let toggle_form_item = MenuItem::with_id(
                app,
                "toggle_form",
                "切换主宠形态（如有）",
                true,
                None::<&str>,
            )?;
            let toggle_lock_item =
                MenuItem::with_id(app, "toggle_lock", "切换鼠标穿透锁定", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 A-Pet", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &open_studio_item,
                    &toggle_pet_item,
                    &toggle_variant_item,
                    &toggle_form_item,
                    &toggle_lock_item,
                    &sep,
                    &quit_item,
                ],
            )?;

            let lock_for_menu = passthrough_locked.clone();
            let last_ign_for_menu = last_ignored.clone();

            let mut tray_builder = TrayIconBuilder::with_id("petv2-tray")
                .tooltip("A-Pet 1.2")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_studio_window(tray.app_handle());
                    }
                })
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open_studio" => show_studio_window(app),
                    "toggle_pet" => {
                        if let Some(w) = app.get_webview_window("pet") {
                            if w.is_visible().unwrap_or(true) {
                                let _ = w.hide();
                            } else {
                                let _ = w.show();
                            }
                        }
                    }
                    "toggle_variant" => {
                        let _ = app.emit("pet-quick-action", "toggle-variant");
                    }
                    "toggle_form" => {
                        let _ = app.emit("pet-quick-action", "toggle-form");
                    }
                    "toggle_lock" => {
                        let next = !lock_for_menu.load(Ordering::Relaxed);
                        lock_for_menu.store(next, Ordering::Relaxed);
                        if next {
                            last_ign_for_menu.store(true, Ordering::Relaxed);
                            if let Some(w) = app.get_webview_window("pet") {
                                let _ = w.set_ignore_cursor_events(true);
                            }
                        }
                        let _ = app.emit("pet-passthrough-lock", next);
                    }
                    "quit" => {
                        if let Some(w) = app.get_webview_window("pet") {
                            let _ = w.show();
                            let _ = w.emit("pet-quick-action", "exit");
                            // A stalled renderer must not trap the user in the app.
                            let handle = app.clone();
                            thread::spawn(move || {
                                thread::sleep(Duration::from_secs(60));
                                handle.exit(0);
                            });
                        } else {
                            app.exit(0);
                        }
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            let screen_handle = handle.clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(2));
                let current = screens(&screen_handle);
                if !current.is_empty() && current != active_screens {
                    fit_overlay(&screen_handle, &current);
                    let _ = screen_handle.emit("desktop-displays", &current);
                    active_screens = current;
                }
            });

            // 30Hz lightweight global cursor tracker for true per-pixel click-through hit-testing
            let poll_handle = handle.clone();
            let poll_lock = passthrough_locked.clone();
            thread::spawn(move || {
                let mut last_xy = (i32::MIN, i32::MIN);
                let mut ticks = 0;
                loop {
                    thread::sleep(Duration::from_millis(33));
                    if poll_lock.load(Ordering::Relaxed) {
                        continue;
                    }
                    let Some((cx, cy)) = get_cursor_pos() else {
                        continue;
                    };
                    ticks += 1;
                    if (cx, cy) == last_xy && ticks < 15 {
                        continue;
                    }
                    ticks = 0;
                    last_xy = (cx, cy);
                    if let Some(pet_win) = poll_handle.get_webview_window("pet") {
                        if !pet_win.is_visible().unwrap_or(false) {
                            continue;
                        }
                        if let (Ok(pos), Ok(scale)) =
                            (pet_win.outer_position(), pet_win.scale_factor())
                        {
                            let lx = (cx - pos.x) as f64 / scale;
                            let ly = (cy - pos.y) as f64 / scale;
                            let _ =
                                pet_win.emit("pet-cursor-screen", CursorPayload { x: lx, y: ly });
                        }
                    }
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running PetV2 tauri application");
}
