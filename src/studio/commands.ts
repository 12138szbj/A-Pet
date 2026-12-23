import type { PetRuntimeConfig } from "../shared/types";

const defs = {
  undo: ["撤销编辑", "Ctrl+Z"],
  redo: ["重做编辑", "Ctrl+Y"],
  group: ["选中候选建立动作夹", "Ctrl+G"],
  remove: ["移除所选节点", "Delete"],
  play: ["播放 / 暂停所选动作", "Space"],
  scene: ["从入口试播情景", "Ctrl+Enter"],
  fit: ["适配画布", "Ctrl+0"],
  large: ["切换大画布", "Ctrl+Shift+F"],
  save: ["同步到桌宠", "Ctrl+S"],
  mute: ["开关宠物动作声音", "Ctrl+Shift+M"],
} as const;
type Command = keyof typeof defs;
type KeyMap = Record<Command, string>;
const defaultKeys = Object.fromEntries(
  Object.entries(defs).map(([key, [, combo]]) => [key, combo]),
) as KeyMap;
const storage = "petv2.studio.shortcuts.v1";
const combo = (e: KeyboardEvent) => {
  const key = e.code.replace(/^(Key|Digit)/, "");
  if (
    !/^(?:[A-Z0-9]|Space|Delete|Enter|Backspace|Arrow(Up|Down|Left|Right)|Home|End|F[1-9]|F1[0-2])$/.test(key)
  )
    return "";
  return [e.ctrlKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key]
    .filter(Boolean)
    .join("+");
};
const scenes = new Set<Command>(["scene", "group", "remove", "fit", "large"]);
const buttons: Partial<Record<Command, string>> = {
  undo: "undoScene",
  redo: "redoScene",
  group: "groupSelection",
  large: "expandGraph",
  scene: "previewScene",
  save: "syncPetBtn",
  fit: "zoomFit",
  remove: "trash",
  play: "btnPlayPause",
};
export function installCommands(execute: Record<Command, () => void>) {
  const get = (id: string) => document.getElementById(id)!;
  const dlg = get("keysDialog") as HTMLDialogElement,
    note = get("keyNote"),
    list = get("keysList");
  let map = { ...defaultKeys },
    draft = { ...map },
    listening: Command | undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(storage) || "{}");
    for (const k of Object.keys(map) as Command[]) if (typeof saved[k] === "string") map[k] = saved[k];
  } catch {}
  function tips() {
    for (const [k, id] of Object.entries(buttons)) {
      const b = get(id);
      if (b) {
        const c = k as Command;
        b.title = defs[c][0] + (map[c] ? " · " + map[c] : "");
      }
    }
  }
  function draw() {
    list.replaceChildren();
    for (const id of Object.keys(defs) as Command[]) {
      const label = document.createElement("span"),
        key = document.createElement("button"),
        clear = document.createElement("button");
      label.textContent = defs[id][0];
      key.dataset.shortcut = id;
      key.textContent = listening === id ? "请按组合键" : draft[id] || "未设置";
      key.className = listening === id ? "accent-btn small" : "ghost-btn";
      clear.className = "mini-btn";
      clear.textContent = "清空";
      key.onclick = () => {
        listening = id;
        note.textContent = "按 Esc 放弃录制。请避开系统快捷键。";
        draw();
      };
      clear.onclick = () => {
        draft[id] = "";
        listening = undefined;
        draw();
      };
      list.append(label, key, clear);
    }
  }
  get("keysOpen").onclick = () => {
    draft = { ...map };
    listening = undefined;
    note.textContent = "点击键位后直接按下新组合。工作室专用，输入文字时保留系统编辑键。";
    draw();
    dlg.showModal();
  };
  get("keysReset").onclick = () => {
    draft = { ...defaultKeys };
    listening = undefined;
    draw();
    note.textContent = "保存后恢复默认键位";
  };
  get("keysCancel").onclick = () => dlg.close();
  get("keysSave").onclick = () => {
    if (listening) {
      note.textContent = "请完成键位录制或按 Esc 放弃";
      return;
    }
    localStorage.setItem(storage, JSON.stringify(draft));
    map = { ...draft };
    tips();
    dlg.close();
  };
  for (const k of ["undo", "redo", "group"] as const) get(buttons[k]!).onclick = execute[k];
  tips();
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || e.metaKey) return;
      if (dlg.open && listening) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") {
          listening = undefined;
          note.textContent = "已取消录制";
          draw();
          return;
        }
        const key = combo(e);
        if (!key) return;
        const other = (Object.keys(defs) as Command[]).find((k) => k !== listening && draft[k] === key);
        if (other) {
          note.textContent = "键位冲突 · " + defs[other][0] + " 已使用 " + key;
          return;
        }
        if (
          ["Alt+F4", "Ctrl+W", "Ctrl+R", "F5", "Ctrl+F5", "Ctrl+Shift+R", "Ctrl+Shift+I", "Alt+Tab"].includes(
            key,
          )
        ) {
          note.textContent = "这是系统或窗口保留组合，请换一个";
          return;
        }
        draft[listening] = key;
        listening = undefined;
        note.textContent = "已录入 " + key + "，记得保存";
        draw();
        return;
      }
      if (
        document.body.dataset.surface !== "studio" ||
        document.querySelector("dialog[open]") ||
        (e.target as Element)?.closest?.("input,select,textarea,[contenteditable=true]")
      )
        return;
      const stroke = combo(e);
      if (!stroke) return;
      const command = (Object.keys(map) as Command[]).find((k) => map[k] === stroke);
      if (!command || (scenes.has(command) && document.body.dataset.panel !== "scene")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) execute[command]();
    },
    true,
  );
}

// Store only data-driven configuration. File payloads and GLTF objects stay outside the undo stack.
export class DraftHistory {
  private past: string[] = [];
  private future: string[] = [];
  private last = "";
  private coalescing: Element | null = null;
  private stamp = 0;
  constructor() {
    document.addEventListener("pointerdown", () => (this.coalescing = null), true);
    document.addEventListener("focusout", () => (this.coalescing = null), true);
  }
  private refresh() {
    (document.getElementById("undoScene") as HTMLButtonElement).disabled = !this.past.length;
    (document.getElementById("redoScene") as HTMLButtonElement).disabled = !this.future.length;
  }
  adopt(cfg: PetRuntimeConfig) {
    this.last = JSON.stringify(cfg);
  }
  reset(cfg: PetRuntimeConfig) {
    this.last = JSON.stringify(cfg);
    this.past = [];
    this.future = [];
    this.coalescing = null;
    this.refresh();
  }
  record(cfg: PetRuntimeConfig) {
    const next = JSON.stringify(cfg),
      target = document.activeElement;
    if (!this.last) {
      this.reset(cfg);
      return;
    }
    if (this.last === next) return;
    const now = performance.now();
    if (!target || target !== this.coalescing || now - this.stamp > 900) {
      this.past.push(this.last);
      while (
        this.past.length > 1 &&
        (this.past.length > 60 || this.past.reduce((a, v) => a + v.length, 0) > 4_000_000)
      )
        this.past.shift();
    }
    this.coalescing = target?.matches("input,textarea") ? target : null;
    this.stamp = now;
    this.last = next;
    this.future = [];
    this.refresh();
  }
  step(forward: boolean): PetRuntimeConfig | undefined {
    const from = forward ? this.future : this.past,
      to = forward ? this.past : this.future,
      next = from.pop();
    if (!next) return;
    to.push(this.last);
    this.last = next;
    this.coalescing = null;
    this.refresh();
    return JSON.parse(next);
  }
}
