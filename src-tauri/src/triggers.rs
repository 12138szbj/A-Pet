//! Explicitly configured Windows desktop events. No key history or global input hook.
use serde::Deserialize;
use tauri::WebviewWindow;
#[cfg(windows)]
use windows::Win32::{
    Foundation::{HWND, POINT},
    System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED},
    UI::{
        Accessibility::{
            CUIAutomation, IUIAutomation, UIA_ListControlTypeId, UIA_PaneControlTypeId,
        },
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT,
        },
        WindowsAndMessaging::{
            GetAncestor, GetClassNameW, PeekMessageW, WindowFromPoint, GA_ROOT, MSG, PM_REMOVE,
            WM_HOTKEY,
        },
    },
};
#[derive(Deserialize)]
pub struct Shortcut {
    id: String,
    mask: u32,
    key: u32,
}
#[cfg(windows)]
fn class(hwnd: HWND) -> String {
    let mut buf = [0u16; 64];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) } as usize;
    String::from_utf16_lossy(&buf[..n])
}
// Only count the desktop's own background. File icons, browser pages, the
// taskbar and blank client areas of other windows must remain ordinary clicks.
#[cfg(windows)]
fn desktop_background(ui: &IUIAutomation, pt: POINT) -> bool {
    unsafe {
        let w = WindowFromPoint(pt);
        let root = GetAncestor(w, GA_ROOT);
        if !matches!(class(root).as_str(), "WorkerW" | "Progman")
            || !matches!(
                class(w).as_str(),
                "SysListView32" | "WorkerW" | "Progman" | "SHELLDLL_DefView"
            )
        {
            return false;
        }
        let Ok(kind) = ui
            .ElementFromPoint(pt)
            .and_then(|el| el.CurrentControlType())
        else {
            return false;
        };
        kind == UIA_ListControlTypeId || kind == UIA_PaneControlTypeId
    }
}
#[cfg(windows)]
fn observe(win: WebviewWindow, rx: std::sync::mpsc::Receiver<(bool, Vec<Shortcut>)>) {
    use std::time::Duration;
    use tauri::Emitter;
    let mut blank = false;
    let mut down = false;
    let mut active = std::collections::HashMap::<i32, String>::new();
    let ui = unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok()
    };
    loop {
        match rx.recv_timeout(Duration::from_millis(if blank {
            12
        } else if active.is_empty() {
            2000
        } else {
            40
        })) {
            Ok((enabled, keys)) => {
                blank = enabled && ui.is_some();
                if enabled && !blank {
                    let _ = win.emit("scene-warning", "无法访问桌面空白区域检测");
                }
                down = blank && unsafe { GetAsyncKeyState(1) } < 0;
                for (i, _) in active.drain() {
                    unsafe {
                        let _ = UnregisterHotKey(None, i);
                    }
                }
                for (n, key) in keys.into_iter().take(64).enumerate() {
                    if key.mask == 0
                        || key.mask > 7
                        || !((48..=57).contains(&key.key) || (65..=90).contains(&key.key))
                    {
                        continue;
                    }
                    let id = 1100 + n as i32;
                    if unsafe {
                        RegisterHotKey(
                            None,
                            id,
                            HOT_KEY_MODIFIERS(key.mask | MOD_NOREPEAT.0),
                            key.key,
                        )
                    }
                    .is_ok()
                    {
                        active.insert(id, key.id);
                    } else {
                        let _ = win.emit("scene-warning", "全局组合键已被占用，请在情景设置里换键");
                    }
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            Err(_) => {}
        }
        if !active.is_empty() {
            let mut msg = MSG::default();
            while unsafe { PeekMessageW(&mut msg, None, WM_HOTKEY, WM_HOTKEY, PM_REMOVE) }.as_bool()
            {
                if let Some(id) = active.get(&(msg.wParam.0 as i32)) {
                    let _ = win.emit("scene-hotkey", id);
                }
            }
        }
        if !blank {
            continue;
        }
        let pressed = unsafe { GetAsyncKeyState(1) } < 0;
        let click = pressed && !down;
        down = pressed;
        if click {
            if let (Some((x, y)), Some(u)) = (super::get_cursor_pos(), ui.as_ref()) {
                if desktop_background(u, POINT { x, y }) {
                    if let (Ok(pos), Ok(z)) = (win.outer_position(), win.scale_factor()) {
                        let _ = win.emit(
                            "desktop-empty-click",
                            [(x - pos.x) as f64 / z, (y - pos.y) as f64 / z],
                        );
                    }
                }
            }
        }
    }
}
#[tauri::command]
pub fn configure_triggers(
    window: WebviewWindow,
    blank: bool,
    keys: Vec<Shortcut>,
) -> Result<(), String> {
    if window.label() != "pet" {
        return Err("Only the desktop pet can subscribe".into());
    }
    #[cfg(windows)]
    {
        static CH: std::sync::OnceLock<std::sync::mpsc::Sender<(bool, Vec<Shortcut>)>> =
            std::sync::OnceLock::new();
        CH.get_or_init(|| {
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || observe(window, rx));
            tx
        })
        .send((blank, keys))
        .map_err(|_| "event service closed".to_string())?
    }
    Ok(())
}
