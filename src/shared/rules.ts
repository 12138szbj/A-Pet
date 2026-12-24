import { separateLines, step, call } from "./actions";
import { regions, type Gesture, type PetScene, type PetRuntimeConfig, type Region } from "./types";
import { describe } from "./behavior";
import { isTauriEnv } from "./storage";

// Small local grammar. Never evaluate the user's instructions as code.
const numbers: Record<string, number> = {
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};
const reactions: [RegExp, string][] = [
  [/跳跃|跳一下|跳起来/, "Jump"],
  [/开心|高兴|打招呼/, "Happy"],
  [/害怕/, "Fear"],
  [/生气|愤怒/, "Anger"],
  [/受惊|惊吓/, "Shock"],
  [/警觉/, "Alert"],
  [/难过/, "Sad"],
  [/放松/, "Relax"],
  [/坐下/, "SitDownLoop"],
  [/待机/, "Idle"],
];
export function propose(raw: string) {
  const input = raw.trim().normalize("NFKC").replace(/\s+/g, "");
  const line =
    raw.match(/[“「"]([^”」"]+)[”」"]/)?.[1] || raw.match(/(?:说|显示|提醒我)[：:]?(.+)$/)?.[1] || "";
  const text = input
    .split(/[“「"]/)[0]
    .replace(/([一两二三四五六七八九十])(?=下|次|点|分钟|小时)/g, (s) => String(numbers[s]));
  const g: Gesture = { kind: "click", mods: "", part: "any", code: "", ms: 600 };
  const interval = text.match(/每(?:隔)?(\d+)(分钟|小时)/);
  const clock = text.match(/(\d{1,2})(?:点(?!击)|:)(\d{1,2})?/);
  const hot = text.match(/((?:(?:ctrl|alt|shift)\+)+)([a-z0-9])/i);
  if (/空白|桌面连点/.test(text)) {
    g.kind = "blank";
    g.count = Number(text.match(/(\d+)(?:下|次)/)?.[1] || 1);
    g.ms = 1500;
    if (g.count! < 1 || g.count! > 10) throw Error("空白连点支持 1 到 10 次");
  } else if (interval) {
    g.kind = "interval";
    g.minutes = Number(interval[1]) * (interval[2] === "小时" ? 60 : 1);
    if (g.minutes < 1 || g.minutes > 1440) throw Error("间隔应在 1 至 1440 分钟之间");
  } else if (clock) {
    let h = +clock[1];
    if (/下午|晚上/.test(text) && h < 12) h += 12;
    const m = Number(clock[2] || 0);
    if (h > 23 || m > 59) throw Error("请输入有效时间");
    g.kind = "clock";
    g.time = [h, m].map((n) => String(n).padStart(2, "0")).join(":");
  } else if (hot) {
    g.kind = "key";
    g.global = /全局/.test(text);
    g.mods = ["Ctrl", "Alt", "Shift"].filter((m) => hot[1].toLowerCase().includes(m.toLowerCase())).join("+");
    g.code = (/\d/.test(hot[2]) ? "Digit" : "Key") + hot[2].toUpperCase();
  } else if (/双击|单击|点击|长按/.test(text)) {
    g.kind = text.includes("双击") ? "double" : text.includes("长按") ? "hold" : "click";
    for (const [r, name] of Object.entries(regions))
      if (
        text.includes(name) ||
        {
          head: /头部|角|耳朵|脸|龙首|下颌/,
          chest: /胸|颈|肩/,
          paws: /爪|手|脚|拳|臂/,
          wings: /翅|翼/,
          body: /腹|腰背/,
          tail: /尾/,
        }[r]!.test(text)
      )
        g.part = r as Region;
    g.mods = /shift/i.test(text) ? "Shift" : "";
  } else
    throw Error("没有识别出触发条件。试试桌面空白连点、每天几点、每隔几分钟、点击部位或 Ctrl+Alt+字母。");
  const ask = /求摸摸|求摸/.test(text),
    follow = /鼠标|光标|指针/.test(text) && /下方|跑来|移动|跑到|位移|跟随|过来/.test(text);
  const clip = reactions.find(([rx]) => rx.test(text))?.[1];
  const steps = [];
  if (follow && !ask) steps.push(step("Run", 0, "", "cursor"));
  if (ask) steps.push(call("ask"));
  if (clip || line) steps.push(step(clip || "Alert", 0, line));
  if (!steps.length) throw Error("请说明动作，如跳跃、开心、求摸摸、跑到鼠标下方，或用引号给出台词。");
  if (follow && !ask && !clip && !line) steps.push(step("Idle", 5));
  const scene: PetScene = { enabled: true, title: describe(g), gesture: g, steps };
  return {
    scene: separateLines(scene),
    summary:
      describe(g) +
      " → " +
      [
        follow && !ask ? "跑到鼠标下方" : "",
        ask ? "求摸摸" : "",
        clip || (!ask && !follow ? "Alert" : ""),
        line ? "「" + line + "」" : "",
      ]
        .filter(Boolean)
        .join(" → "),
  };
}

export function updatePinch(cfg: PetRuntimeConfig, part: Region, kind: "line" | "reaction" | "both") {
  const s = cfg.scenes.pinch,
    edges = s?.graph?.edges;
  if (!edges) return;
  const index = s.steps.findIndex((n) => n.part === part),
    n = edges.find((e) => e.from === index && !s.steps[e.to]?.voice);
  if (index < 0 || !n) return;
  const a = s.steps[n.to],
    f = cfg.game.feedback[part];
  if (!a || a.pool || a.ref || a.wait) return;
  if (kind !== "line") {
    a.source = f.reaction || "Idle";
    delete a.cut;
  }
  if (kind !== "reaction") {
    const v = edges.find((e) => e.from === n.to && !e.disabled && s.steps[e.to]?.voice);
    if (v) {
      s.steps[v.to].line = f.line;
      delete s.steps[v.to].suggestion;
    } else {
      a.line = f.line;
      separateLines(s);
    }
  }
}
export function readPinch(cfg: PetRuntimeConfig) {
  const s = cfg.scenes.pinch;
  if (!s?.graph) return;
  const edges = s.graph.edges;
  s.steps.forEach((p, i) => {
    if (!p.part) return;
    const e = edges.find((k) => k.from === i && !s.steps[k.to].voice);
    if (!e) return;
    const a = s.steps[e.to],
      f = cfg.game.feedback[p.part];
    if (!a || a.pool || a.wait || a.ref) return;
    f.reaction = a.source === "Idle" ? "" : a.source;
    const v = edges.find((k) => k.from === e.to && !k.disabled && s.steps[k.to].voice);
    f.line = v ? s.steps[v.to].line : "";
  });
}
export class Events {
  private times = new Map<string, number>();
  private taps: { x: number; y: number; t: number }[] = [];
  private lastMinute = "";
  constructor(
    private cfg: () => PetRuntimeConfig,
    private run: (id: string) => void,
  ) {}
  reset(register = true, fruitKey = "F") {
    this.times.clear();
    this.taps = [];
    const keys: { id: string; key: number; mask: number }[] = [];
    let blank = false;
    for (const [id, s] of Object.entries(this.cfg().scenes)) {
      const g = s.gesture;
      if (!g || !s.enabled) continue;
      if (g.kind === "blank") blank = true;
      if (g.kind === "interval") this.times.set(id, Date.now() + 60000 * (g.minutes || 1));
      if (g.kind === "key" && g.global)
        keys.push({
          id,
          key: g.code.slice(-1).charCodeAt(0),
          mask:
            (g.mods.includes("Alt") ? 1 : 0) |
            (g.mods.includes("Ctrl") ? 2 : 0) |
            (g.mods.includes("Shift") ? 4 : 0),
        });
    }
    if (/^[A-Z]$/.test(fruitKey)) keys.unshift({ id: "@cocoa", mask: 3, key: fruitKey.charCodeAt(0) });
    if (register && isTauriEnv())
      void import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke("configure_triggers", { keys, blank }))
        .catch(console.warn);
  }
  clock(now = new Date()) {
    const ms = now.getTime(),
      minute = now.toTimeString().slice(0, 5),
      newMinute = this.lastMinute !== minute;
    this.lastMinute = minute;
    for (const [id, s] of Object.entries(this.cfg().scenes)) {
      const g = s.gesture;
      if (!s.enabled || !g) continue;
      if (g.kind === "clock" && newMinute && g.time === minute) this.run(id);
      if (g.kind === "interval" && ms >= (this.times.get(id) ?? Infinity)) {
        this.times.set(id, ms + (g.minutes || 1) * 60000);
        this.run(id);
      }
    }
  }
  blank(x: number, y: number, t = performance.now()) {
    this.taps = this.taps.filter((p) => t - p.t < 5000 && Math.hypot(x - p.x, y - p.y) < 32).slice(-9);
    this.taps.push({ x, y, t });
    for (const [id, s] of Object.entries(this.cfg().scenes)) {
      const g = s.gesture;
      if (!s.enabled || g?.kind !== "blank") continue;
      if (this.taps.filter((p) => t - p.t <= g.ms).length >= (g.count || 1)) {
        this.taps = [];
        this.run(id);
        return;
      }
    }
  }
}
