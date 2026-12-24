import { keyOf, setAuto, tune, tuneParts, textFor } from "./lines";
import { graph } from "./graph";
import { regions, areasFor, defaultPinch, type Region } from "./types";
import { durationOf, normalizeKeys } from "./tempo";
export { advanceTime } from "./tempo";
import { route, pickWeighted, outputs, GateMemory } from "./graph";
import type { ClipTrimEdit, PetFormManifest, PetRuntimeConfig, PetScene, SceneStep } from "./types";

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const RAD = Math.PI / 180;
export const triggers = {
  manual: "桌面演示",
  click: "单击身体",
  pat: "来回摸摸",
  ask: "求摸摸",
  rapid: "快速连点",
  low: "低处轻放",
  land: "中段落地",
  impact: "高处摔晕",
  sleep: "小睡与苏醒",
  roam: "自主活动",
  stay: "原地陪伴",
  care: "偶尔关怀",
  carry: "提住不动",
  stroke: "拖动划水",
  pinch: "捏捏",
};
export type Trigger = keyof typeof triggers;
export const sleepSlots = ["sleepStand", "sleepStart", "sleepLoop", "sleepEnd"];

export function step(source: string, hold = 0, line = "", motion: SceneStep["motion"] = "still"): SceneStep {
  return {
    source,
    hold,
    line,
    motion: source === "Jump" || source === "@jump" ? "jump" : motion,
    speed: 1,
    angle: -1,
    eye: -1,
  };
}
export const call = (ref: string): SceneStep => ({ ...step("Idle"), ref });
export const waitFor = (seconds = 6): SceneStep => ({ ...step("Idle"), wait: { seconds, kind: "pet" } });
export function separateLines(s: PetScene): PetScene {
  const list = s.steps.slice();
  for (const [i, n] of list.entries()) {
    if (n.voice) {
      n.voice = { lang: n.voice.lang || "zh-CN" };
      continue;
    }
    if (!n.line) continue;
    const g = (s.graph ??= graph(s));
    let owner = i;
    if (n.pool || n.wait || n.ref) {
      const before = g.edges.find(
        (e) =>
          e.to === i && e.from >= 0 && !(s.steps[e.from].pool || s.steps[e.from].wait || s.steps[e.from].ref),
      );
      if (before) owner = before.from;
      else {
        owner = s.steps.push({ ...step("Idle"), label: "旧台词载体" }) - 1;
        for (const edge of g.edges) if (edge.to === i) edge.to = owner;
        g.edges.push({ from: owner, to: i, weight: 40 });
      }
    }
    const others = outputs(s, owner, true);
    const to =
      s.steps.push({
        ...step("Idle", 0, n.line),
        voice: { lang: "zh-CN" },
        ...(others.length ? { label: "旧备用台词" } : {}),
      }) - 1;
    n.line = "";
    g.edges.push({
      from: owner,
      to,
      weight: 40,
      ...(others.some((v) => !v.disabled) ? { disabled: true } : {}),
    });
  }
  return s;
}
export function pinchPreset(cfg: PetRuntimeConfig): PetScene {
  const scene: PetScene = { enabled: true, steps: [], graph: { pos: {}, edges: [] } };
  for (const [part, label] of Object.entries(areasFor(cfg.formId))) {
    const r = part as Region,
      f = cfg.game.feedback[r];
    const i = scene.steps.push({ ...step("Idle"), pool: true, part: r, label }) - 1;
    scene.steps.push(step(f.reaction || "Idle", 0, f.line));
    scene.graph!.edges.push({ from: -1, to: i, weight: 40 }, { from: i, to: i + 1, weight: 40 });
  }
  separateLines(scene);
  for (const [i, n] of scene.steps.entries())
    if (n.part) {
      for (const a of outputs(scene, i))
        for (const e of outputs(scene, a.to, true)) {
          const line = scene.steps[e.to];
          if (line.line === textFor(cfg, n.part)) setAuto(cfg, line, n.part);
        }
    }
  return scene;
}
function petRequest(): PetScene {
  return separateLines({
    enabled: true,
    steps: [
      step("Run", 0, "", "project"),
      step("@askPat", 0, "摸摸我？"),
      waitFor(),
      call("pat"),
      step("Sad", 0, "下次再摸摸吧。"),
    ],
    graph: {
      pos: {},
      edges: [
        [-1, 0],
        [0, 1],
        [1, 2],
        [2, 3],
        [2, 4],
      ].map(([from, to]) => ({ from, to, weight: 40 })),
    },
  });
}
export function prepareConfig(cfg: PetRuntimeConfig, legacy = false) {
  const upgrade = !cfg.roster;
  cfg.roster ??= { visible: [], profiles: {} };
  Reflect.deleteProperty(cfg, "sparkles");
  cfg.care ??= { min: 12, max: 25 };
  cfg.nickname ??= "";
  if (legacy) {
    const old = cfg.scenes.ask,
      rs = cfg.scenes.roam;
    if (
      old?.steps.length === 3 &&
      old.steps.map((v) => v.source).join() === "@askPat,@askPat,@sad" &&
      !old.graph &&
      old.steps.every(
        (v, i) =>
          !v.cut &&
          !v.hold &&
          v.speed === 1 &&
          v.line === (i ? "" : "摸摸我？") &&
          v.eye === -1 &&
          v.angle === -1 &&
          !v.label,
      )
    ) {
      cfg.scenes.ask = { ...petRequest(), enabled: old.enabled, muted: old.muted };
    }
    if (rs)
      for (const [i, n] of rs.steps.entries())
        if (
          n.source === "@askPat" &&
          n.line === "摸摸我？" &&
          !n.cut &&
          n.speed === 1 &&
          !n.hold &&
          !n.label &&
          !outputs(rs, i).length &&
          !outputs(rs, i, true).length
        ) {
          rs.steps[i] = call("ask");
        }
    for (const [key, id] of [
      ["drag", "carry"],
      ["swim", "stroke"],
    ]) {
      if (cfg.slotOverrides[key]) cfg.scenes[id] = { enabled: true, steps: [step(cfg.slotOverrides[key])] };
      delete cfg.slotOverrides[key];
    }
  }
  if (typeof cfg.lineStyle !== "string") cfg.lineStyle = "";
  cfg.lineMode = cfg.lineMode === "nsfw" ? "nsfw" : "sfw";
  const oldStyle = !cfg.dialogueVersion;
  cfg.game.feedback.wings ??= structuredClone(defaultPinch.feedback.wings);
  if (oldStyle) tuneParts(cfg);
  for (const f of Object.values(cfg.game.feedback)) {
    delete (f as any).voice;
    delete (f as any).pitch;
  }
  for (const [id, s] of Object.entries(cfg.scenes)) {
    if (legacy && id === "sleep") s.steps.slice(0, 4).forEach((n, i) => (n.phase = sleepSlots[i]));
    separateLines(s);
    if (upgrade && (id === "ask" || id === cfg.links.ask) && s.steps.length) {
      for (const n of s.steps) if (n.motion === "cursor") n.motion = "project";
      if (!s.steps.some((n) => n.motion === "project")) {
        const runs = outputs(s, -1).map((e) => s.steps[e.to]);
        if (
          runs.length &&
          runs.every((a) => a.motion === "run" || a.source === "Run" || a.source === "@run")
        ) {
          for (const a of runs) a.motion = "project";
          continue;
        }
        const g = (s.graph ??= graph(s)),
          run = s.steps.push(step("Run", 0, "", "project")) - 1;
        for (const edge of g.edges) if (edge.from === -1) edge.from = run;
        g.edges.push({ from: -1, to: run, weight: 40 });
      }
    }
  }
  if (!cfg.behavior.hidden.includes("pinch")) cfg.scenes.pinch ??= pinchPreset(cfg);
  if (legacy) {
    cfg.scenes["combo-time-example"] ??= separateLines({
      enabled: true,
      title: "午间提醒",
      gesture: { kind: "clock", time: "12:00", mods: "", ms: 0, code: "", part: "any" },
      steps: [step("Relax", 0, "中午啦，起来活动一下吧！")],
    });
    cfg.scenes["combo-key-example"] ??= separateLines({
      enabled: true,
      title: "按键问候",
      gesture: { kind: "key", code: "KeyP", mods: "Ctrl+Alt", ms: 0, part: "any" },
      steps: [step("Happy", 0, "我在这里！")],
    });
  }
  for (const [id, s] of Object.entries(cfg.scenes)) {
    if (
      oldStyle &&
      (Object.hasOwn(triggers, id) || ["combo-key-example", "combo-time-example"].includes(id))
    ) {
      if (
        id === "pinch" &&
        s.graph &&
        areasFor(cfg.formId).wings &&
        !s.steps.some((n) => n.part === "wings") &&
        Object.keys(regions)
          .filter((k) => k !== "wings")
          .every((k) => s.steps.some((n) => n.part === k))
      ) {
        const i =
          s.steps.push({ ...step("Idle"), pool: true, part: "wings", label: areasFor(cfg.formId).wings }) - 1;
        s.steps.push(step(cfg.game.feedback.wings.reaction, 0, cfg.game.feedback.wings.line));
        s.graph.edges.push({ from: -1, to: i, weight: 40 }, { from: i, to: i + 1, weight: 40 });
        separateLines(s);
      }
      const template = Object.hasOwn(triggers, id) ? example(id as Trigger) : null;
      if (
        id === "click" &&
        s.steps.length === 2 &&
        s.steps[0].source === "Happy" &&
        s.steps[1].line === "嗷呜！" &&
        !s.steps[0].cut
      )
        s.steps[0].source = clickSource(cfg);
      s.steps.forEach((a, i) => {
        outputs(s, i, true).forEach((edge, j) => {
          const n = s.steps[edge.to],
            key = keyOf(s, id, i, j);
          if (n.voice?.lang !== "zh-CN" || n.suggestion) return;
          const old = template?.steps[edge.to];
          const defaults =
            id === "pinch"
              ? [defaultPinch.feedback[key as Region]?.line, textFor(cfg, key)]
              : id === "combo-time-example"
                ? ["中午啦，起来活动一下吧！"]
                : id === "combo-key-example"
                  ? ["我在这里！"]
                  : [old?.voice ? old.line : ""];
          if (n.line && defaults.includes(n.line)) setAuto(cfg, n, key);
        });
      });
    }
    tune(s, id, cfg);
  }
  // Keep feedback editor and the active, separately wired line in sync.
  if (cfg.scenes.pinch && cfg.dialogueVersion !== 2) {
    const s = cfg.scenes.pinch;
    for (const [i, n] of s.steps.entries())
      if (n.part) {
        const act = outputs(s, i)[0];
        if (!act) continue;
        const v = outputs(s, act.to, true)[0];
        if (v && s.steps[v.to].suggestion) cfg.game.feedback[n.part].line = s.steps[v.to].line;
      }
  }
  cfg.dialogueVersion = 2;
  return cfg;
}
function clickSource(cfg: PetRuntimeConfig) {
  return cfg.formId.startsWith("Fir_") ? "Show" : cfg.formId.startsWith("Gho_") ? "Alert" : "Happy";
}
export function example(id: Trigger, cfg?: PetRuntimeConfig) {
  const scene = buildExample(id);
  if (id === "sleep") scene.steps.forEach((n, i) => (n.phase = sleepSlots[i]));
  if (!cfg) return separateLines(scene);
  if (id === "pinch") return pinchPreset(cfg);
  if (id === "click") scene.steps[0].source = clickSource(cfg);
  separateLines(scene);
  for (const [i, a] of scene.steps.slice().entries()) {
    if (a.voice || a.pool || a.ref || a.wait) continue;
    const links = outputs(scene, i, true);
    links.forEach((e, j) => setAuto(cfg, scene.steps[e.to], keyOf(scene, id, i, j)));
    // Voice wires never alter the control-flow path. Keep loops and sleep quiet.
    if (
      !links.length &&
      (id === "pat" ||
        id === "land" ||
        (id === "sleep" && [1, 3].includes(i)) ||
        (id === "roam" && [5, 6, 7, 8, 9, 11].includes(i)) ||
        id === "stay" ||
        id === "carry" ||
        id === "stroke")
    ) {
      const g = (scene.graph ??= graph(scene)),
        n = { ...step("Idle"), voice: { lang: "zh-CN" } };
      setAuto(cfg, n, keyOf(scene, id, i));
      const to = scene.steps.push(n) - 1;
      g.edges.push({
        from: i,
        to,
        weight: 40,
        chance: ({ roam: 14, stay: 7, stroke: 12, carry: 28, land: 25 } as Record<string, number>)[id] ?? 100,
      });
    }
  }
  return scene;
}
function buildExample(id: Trigger): PetScene {
  if (id === "pinch")
    return pinchPreset({ game: defaultPinch, formId: "Dem_Daemo3_001" } as PetRuntimeConfig);
  if (id === "carry" || id === "stroke" || id === "stay")
    return { enabled: true, steps: [step(id === "carry" ? "SwimIdle" : id === "stroke" ? "Swim" : "Idle")] };
  if (id === "ask") return petRequest();
  if (id === "care") {
    const lines = [
      "盯着屏幕好久啦，看看远处吧。",
      "我去喝水了，你也喝一口？",
      "肩膀放松一点，陪我伸个懒腰吧。",
      "今天辛苦啦，我还在这里陪你。",
      "要不要起来走一圈？我陪你。",
    ];
    return {
      enabled: true,
      steps: [
        step("Relax"),
        ...lines.map((line) => ({ ...step("Idle", 0, line), voice: { lang: "zh-CN" } })),
      ],
      graph: {
        pos: {},
        edges: [
          { from: -1, to: 0, weight: 40 },
          ...lines.map((_, i) => ({ from: 0, to: i + 1, weight: 40 })),
        ],
      },
    };
  }
  const box = (label: string) => ({ ...step("Idle"), pool: true, label });
  const loop = (name: string, min: number, max: number, motion: SceneStep["motion"] = "still") => ({
    ...step(name, min, "", motion),
    rounds: { kind: "seconds" as const, min, max },
  });
  const branches = (steps: SceneStep[], edges: number[][]): PetScene => ({
    enabled: true,
    steps,
    graph: { pos: {}, edges: edges.map(([from, to, weight = 40]) => ({ from, to, weight })) },
  });
  if (id === "roam")
    return branches(
      [
        box("待机"),
        box("移动"),
        box("跳跃"),
        box("睡觉"),
        loop("Idle", 6, 16),
        step("Alert"),
        loop("Walk", 3, 7, "walk"),
        loop("Run", 1.6, 3.5, "run"),
        step("Jump", 0, "", "jump"),
        step("SleepStart"),
        loop("SleepLoop", 12, 22),
        step("SleepEnd"),
        call("ask"),
      ],
      [
        [-1, 0, 34],
        [-1, 1, 38],
        [-1, 2, 10],
        [-1, 3, 13],
        [-1, 12, 5],
        [0, 4, 70],
        [0, 5, 30],
        [1, 6, 65],
        [1, 7, 35],
        [2, 8],
        [3, 9],
        [9, 10],
        [10, 11],
      ],
    );
  if (id === "rapid")
    return branches(
      [
        { ...box("连点计数"), gate: { after: 3, reset: 30 } },
        step("Shock", 0, "轻一点！"),
        step("Anger", 0, "真的要生气了！"),
      ],
      [
        [-1, 0],
        [0, 1],
        [0, 2],
      ],
    );
  if (id === "pat")
    return {
      enabled: true,
      steps: [
        { ...step("@idle"), pool: true },
        { ...step("@happy"), label: "开心 A" },
        { ...step("@show"), label: "开心 B" },
        { ...step("@relax", 2, "再摸一下。"), label: "放松" },
      ],
      graph: {
        pos: {},
        edges: [{ from: -1, to: 0, weight: 40 }, ...[1, 2, 3].map((to) => ({ from: 0, to, weight: 40 }))],
      },
    };
  const steps = {
    manual: [step("@alert", 1.3, "听见你啦。"), step("@run", 1.9, "", "run"), step("@happy", 0, "摸摸我？")],
    click: [step("Happy", 0, "嗷呜！")],
    low: [step("Idle")],
    land: [step("Landing")],

    impact: [step("@landHeavy", 0, "呜……摔晕了。"), step("@sad", 0, "下次轻点放我下来。")],
    sleep: [step("@sleepStand", 2.6), step("@sleepStart"), step("@sleepLoop", 14), step("@sleepEnd")],
  }[id];
  return { enabled: !["low", "pat"].includes(id), steps };
}
export function sceneFor(cfg: PetRuntimeConfig, id: Trigger): PetScene {
  const link = cfg.links[id];
  if (id !== "sleep" && link && link !== "sleep") {
    const target = cfg.scenes[link] ?? (Object.hasOwn(triggers, link) ? example(link as Trigger, cfg) : null);
    if (target) return { ...target, enabled: true };
  }
  if (cfg.behavior.hidden.includes(id)) return { enabled: false, steps: [] };
  return cfg.scenes[id] ?? example(id, cfg);
}

export function sourceFor(source: string, cfg: PetRuntimeConfig, form: PetFormManifest): string {
  if (!source.startsWith("@")) return source;
  const key = source.slice(1);
  const base = key === "entry" ? "walk" : key === "leave" ? "run" : key;
  return cfg.slotOverrides[key] || cfg.slotOverrides[base] || form.animations.slots[base] || "Idle";
}

export function clipEdit(raw: ClipTrimEdit | undefined, duration: number): ClipTrimEdit {
  const end = Math.max(0.001, duration);
  const gap = Math.min(0.01, end);
  const start = clamp(raw?.inTime || 0, 0, end - gap);
  return {
    inTime: start,
    outTime: clamp(raw?.outTime || end, start + gap, end),
    speed: clamp(raw?.speed || 1, 0.05, 8),
    keys: normalizeKeys(raw?.keys, end),
    reverse: !!raw?.reverse,
    loop: raw?.loop ?? true,
  };
}

// Protected facial cues take precedence over the global pose. A per-step cue
// is an intentional override, e.g. choosing the original spiral for Stun.
export function expression(clip: string, slot: string, progress: number, manual: number, cue = -1): number {
  if (cue >= 0) return cue;
  const key = slot.replace(/^@/, "").toLowerCase();
  const name = clip.toLowerCase();
  if (key === "sleepend" || (name === "sleepend" && !/^(sleep|landheavy)/.test(key)))
    return progress < 0.09 ? 4 : progress < 0.16 ? 6 : manual;
  if (/^(stun|landheavy)/.test(key)) return 7;
  if (key === "sleepstart" || (name === "sleepstart" && !key.startsWith("sleep")))
    return progress < 0.21 ? 0 : progress < 0.32 ? 6 : 4;
  if (/^(sleep|die)/.test(key)) return 4;
  if (name === "stun") return 7;
  if (/^(sleep|die)/.test(name)) return 4;
  if (manual >= 0) return manual;
  if (key === "pinch") return 6;
  if (["shock", "fear"].includes(key) || ["shock", "fear"].includes(name)) return progress < 0.18 ? 2 : 0;
  if (key === "happy" || name === "happy") return progress > 0.77 && progress < 0.93 ? 1 : 0;
  if (name === "anger") return 5;
  return -1;
}

// Prefer integral cycles within the requested interval. If none fits, take the closest complete cycle.
export function cycleRange(s: SceneStep, period: number) {
  const r = s.rounds;
  if (!r) {
    const n = s.hold ? Math.max(1, Math.round(s.hold / period)) : 1;
    return [n, n];
  }
  if (r.kind === "cycles") return [Math.max(1, Math.round(r.min)), Math.max(1, Math.round(r.max))];
  const lo = Math.max(1, Math.ceil(r.min / period - 1e-6)),
    hi = Math.floor(r.max / period + 1e-6);
  const nearest = Math.max(1, Math.round(((r.min + r.max) * 0.5) / period));
  return hi < lo ? [nearest, nearest] : [lo, hi];
}
export interface Cue extends SceneStep {
  waitCard?: number;
  voiceIndex?: number;
  card?: number;
  nested?: boolean;
  block?: { id: string; index: number };
  carryPhase?: boolean;
  cycles?: number;
  clip: string;
  edit: ClipTrimEdit;
  slot: string;
  seconds: number;
  contact?: boolean;
}
export function cueFor(
  s: SceneStep,
  cfg: PetRuntimeConfig,
  form: PetFormManifest,
  duration: (clip: string) => number,
  slot = s.source,
): Cue {
  let clip = sourceFor(s.source, cfg, form);
  if (!(duration(clip) > 0)) clip = form.animations.slots[slot.replace(/^@/, "")] || "Idle";
  if (!(duration(clip) > 0)) clip = "Idle";
  const base = clipEdit(cfg.clipEdits[clip] ?? cfg.slices.find((t) => t.id === clip)?.base, duration(clip));
  const edit =
    s.cut?.clip === clip
      ? clipEdit({ ...base, ...s.cut, speed: s.cut.speed ?? base.speed }, duration(clip))
      : base;
  edit.speed *= s.speed;
  if (edit.keys) edit.keys = edit.keys.map((k) => ({ ...k, rate: k.rate * s.speed }));
  const period = durationOf(edit);
  const [lo, hi] = cycleRange(s, period);
  const cycles = lo === hi ? lo : lo + Math.floor(Math.random() * (hi - lo + 1));
  edit.loop = s.hold > 0 || !!s.rounds;
  return { ...s, line: "", slot, clip, edit, cycles, seconds: period * cycles };
}

export function plan(
  id: Trigger,
  cfg: PetRuntimeConfig,
  form: PetFormManifest,
  duration: (clip: string) => number,
  memory?: GateMemory,
): Cue[] {
  return sequence(cfg, id, form, duration, memory);
}
export function compile(
  scene: PetScene,
  path: number[],
  id: Trigger | string,
  cfg: PetRuntimeConfig,
  form: PetFormManifest,
  duration: (clip: string) => number,
): Cue[] {
  return path.map((index, i) => {
    let s = scene.steps[index];
    const v = pickWeighted(outputs(scene, index, true));
    const cue = cueFor(
      s,
      cfg,
      form,
      duration,
      s.phase || (id === "impact" && i === 0 ? "landHeavy" : s.source),
    );
    cue.contact =
      ["click", "pat", "pinch"].includes(id) || ["click", "pat", "pinch"].some((k) => cfg.links[k] === id);
    if (v >= 0) {
      cue.line = scene.steps[v].line;
      cue.voice = scene.steps[v].voice;
      cue.voiceIndex = v;
    }
    return cue;
  });
}

// Resolve nested scenes only along the chosen branch. A wait defers traversal
// of both exits until a real input or timeout, while the caller retains its tail.
export function sequence(
  cfg: PetRuntimeConfig,
  key: string,
  form: PetFormManifest,
  duration: (id: string) => number,
  memory = new GateMemory(),
  opts: {
    node?: number;
    outcome?: number;
    part?: string;
    preview?: boolean;
    exact?: boolean;
    stack?: string[];
    budget?: { n: number };
  } = {},
): Cue[] {
  const id = opts.exact ? key : cfg.links[key] || key;
  const stack = opts.stack || [],
    budget = opts.budget || { n: 256 };
  if (stack.includes(id) || stack.length >= 12 || --budget.n < 0) return [];
  const s = cfg.scenes[id] ?? (Object.hasOwn(triggers, id) ? example(id as Trigger, cfg) : undefined);
  if (!s || cfg.behavior.hidden.includes(id) || (s.muted && !opts.exact)) return [];
  const { node, outcome, part, preview } = opts;
  const path =
    node !== undefined && outcome === undefined && !s.steps[node]?.pool
      ? [node]
      : route(s, preview ? () => 0 : Math.random, memory, id, Date.now(), node ?? -1, outcome, part);
  const tagged = compile(s, path, key, cfg, form, duration);
  const cues: Cue[] = [];
  for (const [j, index] of path.entries()) {
    const n = s.steps[index];
    if (--budget.n < 0) break;
    if (n.ref) {
      const nested = sequence(cfg, n.ref, form, duration, memory, {
        stack: [...stack, id],
        budget,
        part,
        preview,
      });
      for (const c of nested) {
        c.card = index;
        c.nested = true;
      }
      cues.push(...nested);
    } else {
      const cue = tagged[j];
      cue.card = index;
      if (n.wait) {
        cue.block = { id, index };
        cue.seconds = Infinity;
        cue.edit.loop = true;
        cue.hold = Infinity;
      }
      cues.push(cue);
    }
  }
  return cues;
}
export function referenceProblem(cfg: PetRuntimeConfig) {
  const visited = new Map<string, number>();
  const walk = (key: string, stack: string[]): string => {
    if (stack.includes(key))
      return (
        "子情景引用循环 · " +
        [...stack, key].map((k) => cfg.scenes[k]?.title || triggers[k as Trigger] || k).join(" → ")
      );
    if (stack.length >= 12) return "子情景超过 12 层";
    if ((visited.get(key) ?? -1) >= stack.length) return "";
    const scene = cfg.scenes[key] ?? (Object.hasOwn(triggers, key) ? example(key as Trigger) : null);
    if (!scene || cfg.behavior.hidden.includes(key)) return "找不到子情景 " + key;
    for (const n of scene.steps)
      if (n.ref) {
        const msg = walk(cfg.links[n.ref] || n.ref, [...stack, key]);
        if (msg) return msg;
      }
    visited.set(key, stack.length);
    return "";
  };
  for (const id of new Set([...Object.keys(triggers), ...Object.keys(cfg.scenes)]))
    if (!cfg.behavior.hidden.includes(id)) {
      const err = walk(id, []);
      if (err) return err;
    }
  return "";
}

// Both players use a capped angular velocity. Only a real boundary requests
// a U-turn. A change of state cannot reset the heading.
export class Heading {
  dir: -1 | 1 = -1;
  yaw: number;
  velocity = 0;
  constructor(angle: number) {
    this.yaw = -angle;
  }
  advance(dt: number, angle: number): number {
    const target = this.dir * angle;
    // Analytically integrated critically damped spring with a speed cap.
    const last = this.yaw,
      d = last - target,
      a = this.velocity + 8 * d,
      decay = Math.exp(-8 * dt);
    this.yaw = last + clamp(target + (d + dt * a) * decay - last, -124 * dt, 124 * dt);
    this.velocity = clamp((this.velocity - 8 * a * dt) * decay, -124, 124);
    if (Math.abs(this.yaw - target) < 0.02 && Math.abs(this.velocity) < 0.1) {
      this.yaw = target;
      this.velocity = 0;
    }
    return this.yaw;
  }
  travelFactor(angle: number): number {
    return angle < 1 ? 1 : clamp((this.yaw * this.dir) / Math.min(angle, 18), 0, 1);
  }
}

export function speedFor(
  motion: SceneStep["motion"],
  height: number,
  rate: number,
  physics = { walk: 94, run: 242 },
): number {
  return (((motion === "walk" ? physics.walk : motion === "run" ? physics.run : 0) * height) / 260) * rate;
}
