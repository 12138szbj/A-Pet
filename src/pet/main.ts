import { createFetch, type Runner } from "./cocoa";
import { textFor } from "../shared/lines";
import { actors, personal, family, profileFor } from "../shared/companions";
import { PetSounds } from "../shared/sound";
import { dropTier, modifiers, response } from "../shared/behavior";
import { areas, choose, watch, type ScreenInfo } from "../shared/displays";
import { GateMemory } from "../shared/graph";
import { sequence } from "../shared/actions";
import { Events } from "../shared/rules";
import type { Region } from "../shared/types";
import { route } from "../shared/graph";
import { compile } from "../shared/actions";
import "./pet.css";
import { Pet3DEngine } from "../shared/petEngine";
import {
  broadcastConfig,
  fetchManifest,
  isTauriEnv,
  listenConfigSync,
  loadSavedConfig,
  tauriOpenStudio,
  tauriQuitApp,
  tauriSetPassthrough,
} from "../shared/storage";
import { PetFormManifest, PetManifest, PetRuntimeConfig } from "../shared/types";

import { clamp, cueFor, plan, sceneFor, step, type Trigger, type Cue } from "../shared/actions";
import { Player } from "../shared/player";

type Mode =
  | "fetch"
  | "prize"
  | "entry"
  | "leave"
  | Trigger
  | "idle"
  | "walk"
  | "run"
  | "drag"
  | "fall"
  | "land"
  | "pinch"
  | "happy"
  | "shock";
type Actor = {
  runner: Runner;
  rebind: () => void;
  arrival: number;
  key: string;
  dispose: () => void;
  lead: (flag: boolean) => void;
  hit: (x: number, y: number) => boolean;
  captured: () => boolean;
  canvas: HTMLCanvasElement;
  update: (next: PetRuntimeConfig) => Promise<void>;
};
const controllers: Actor[] = [];
let master = loadSavedConfig(),
  ignored = true,
  lastHitCheck = 0;
let lock = false;
const cocoa = createFetch(
  () => controllers.map((a) => a.runner),
  (aim) => {
    ignored = !aim;
    if (isTauriEnv()) void tauriSetPassthrough(!aim);
  },
  () => profileFor(master, actors(master)[0])?.physics.gravity ?? 1700,
);
function toss() {
  if (!lock) cocoa.toggle();
}
window.addEventListener("keydown", (e) => {
  if (
    !isTauriEnv() &&
    e.altKey &&
    e.ctrlKey &&
    !e.shiftKey &&
    !e.repeat &&
    e.code === "Key" + (master.roster.fruitKey ?? "F")
  ) {
    e.preventDefault();
    toss();
  }
});
window.addEventListener("storage", (e) => {
  if (e.key === "apet.throw" && Math.abs(Date.now() - Number(e.newValue)) < 2000) toss();
});
function dispatch(cursor: { x: number; y: number } | null, force: boolean) {
  if (cocoa.aiming || lock) return;
  const native = isTauriEnv(),
    multi = controllers.length > 1;
  if (!native && !multi) return;
  const now = performance.now();
  if (!force && now - lastHitCheck < 30) return;
  lastHitCheck = now;
  const target =
    controllers.find((a) => a.captured()) ||
    (cursor ? [...controllers].reverse().find((a) => a.hit(cursor.x, cursor.y)) : null);
  for (const a of controllers) a.canvas.style.pointerEvents = !multi || a === target ? "auto" : "none";
  if (native && (ignored !== !target || force)) {
    ignored = !target;
    void tauriSetPassthrough(ignored);
  }
}
function mount(host: HTMLElement, initial: PetRuntimeConfig, slot: number): Actor {
  let primary = slot === 0;
  // Reserve one destination for the lifetime of each actor, even if another leaves mid-entry.
  let arrival = 0;
  while (controllers.some((a) => a.arrival === arrival)) arrival++;
  const life = new AbortController(),
    cleanups: (() => void)[] = [];
  function onWindow<K extends keyof WindowEventMap>(
    type: K,
    handler: (e: WindowEventMap[K]) => void,
    capture = false,
  ) {
    globalThis.addEventListener(type, handler as EventListener, { capture, signal: life.signal });
  }
  let ready = false;
  const actorEl = host.querySelector('[data-role="petActor"]') as HTMLDivElement;
  const canvasEl = host.querySelector('[data-role="petCanvas"]') as HTMLCanvasElement;
  const bubbleEl = host.querySelector('[data-role="speechBubble"]') as HTMLDivElement;
  const radialEl = host.querySelector('[data-role="radialMenu"]') as HTMLDivElement;
  const browserHintEl = host.querySelector('[data-role="browserHint"]') as HTMLDivElement;
  const openStudioBtn = host.querySelector('[data-role="openStudioBtn"]') as HTMLButtonElement;

  if (primary && !isTauriEnv()) {
    document.body.classList.add("browser-preview");
    browserHintEl.hidden = false;
    openStudioBtn.addEventListener("click", () => tauriOpenStudio());
  }

  const engine = new Pet3DEngine(canvasEl, { transparent: true, pixelLimit: 1.35 });

  let manifest: PetManifest;
  let config: PetRuntimeConfig = initial;
  actorEl.dataset.partner = family(config.formId);
  let form: PetFormManifest;
  const player = new Player(engine, () => config);
  const sounds = new PetSounds(player, () => form, true);
  let mode: Mode = "idle";
  let quitting = false,
    exited = false;
  let x = 0,
    y = innerHeight,
    vx = 0,
    vy = 0;
  let width = 0,
    height = 0,
    unit = 260;
  let exitDebt = false,
    wakeRequested = false;
  let chase: { x: number; y: number; screen: typeof active; arrived: boolean } | undefined;
  let queued: Trigger | null = null;
  let flight: { start: number; dx: number; prev: number } | null = null;
  const shadow = document.createElement("div");
  if (primary) shadow.id = "jumpShadow";
  shadow.className = "jumpShadow";
  shadow.hidden = true;
  document.body.append(shadow);
  let leftBound = 0,
    rightBound = innerWidth;
  let busy = false;
  let cursor: { x: number; y: number } | null = null;

  let bubbleTimers: number[] = [];
  let pointer: number | null = null;
  let origin = { x: 0, y: 0, px: 0, py: 0 };
  let sample = { x: 0, y: 0, t: 0 };
  let clicks: number[] = [];
  let nextRapid = 0,
    nextAsk = 0;
  let rub: { x: number; y: number; t: number }[] = [];
  let nextRub = 0;

  let chosenScene = "";
  let approach: { x: number; y: number; dx: number; dy: number; time: number } | null = null;
  let atCursor = false;
  let triggerPoint: { x: number; y: number } | null = null;
  let pinchPath: Cue[] = [];
  let draggingKey = "";
  const events = new Events(
    () => config,
    (id) => {
      if (
        !busy &&
        !chase &&
        pointer === null &&
        radialEl.hidden &&
        !quitting &&
        !["entry", "sleep", "drag", "fall", "pinch", "leave", "impact", "land"].includes(mode) &&
        !player.cue?.block
      )
        custom(id);
    },
  );
  function answer(kind: "tap" | "rub") {
    const v = player.cue?.wait;
    if (!player.cue?.block || !v || !(v.kind === kind || v.kind === "pet")) return false;
    cancelTap();
    clicks = [];
    rub = [];
    silence();
    return player.resolve(true, form, gateMemory);
  }
  function travel(c: Cue) {
    const target = triggerPoint ?? { x: active.left + active.width / 2, y: active.floor - unit * 0.7 };
    if (config.behavior.display.id === "auto") {
      const area = choose(physicalScreens, "auto", target.x, target.y);
      if (area.id !== active.id) {
        const fromX = x,
          fromY = y;
        selectScreen(area.id);
        position();
        // The pet window spans the virtual desktop; keep the world coordinates
        // while moving between work areas with different origins/floors.
        x = fromX;
        y = fromY;
      }
    }
    const dx = clamp(target.x, leftBound, rightBound) - x;
    const foot =
      c.motion === "project"
        ? active.floor
        : clamp(target.y + unit * 0.66, Math.min(active.top + unit * 1.36 + 12, active.floor), active.floor);
    const dy = foot - y;
    const time = Math.max(
      Math.hypot(dx, dy) / Math.max(1, config.physics.run * c.speed),
      c.motion === "project" ? 0.4 : 0.2,
    );
    c.edit.loop = true;
    if (!c.block) c.seconds = time;
    c.hold = time;
    if (Math.abs(dx) > 1) player.heading.dir = dx > 0 ? 1 : -1;
    actorEl.dataset.targetX = String(x + dx);
    approach = { x, y, dx, dy, time };
    atCursor = true;
  }
  function carry(moving: boolean) {
    const key = moving ? "stroke" : "carry";
    if (mode === "drag" && key === draggingKey) return;
    const continuing = mode === "drag";
    let list = sceneFor(config, key).enabled ? sequence(config, key, form, player.duration, gateMemory) : [];
    if (!list.length) list = [cueFor(step("Idle"), config, form, player.duration)];
    for (const c of list) c.motion = "still";
    const end = list[list.length - 1];
    end.edit.loop = true;
    end.hold = end.seconds = Infinity;
    draggingKey = key;
    actorEl.dataset.scene = key;
    if (
      continuing &&
      list.length === 1 &&
      player.lastStep &&
      player.cue?.clip === list[0].clip &&
      JSON.stringify(player.cue.edit) === JSON.stringify(list[0].edit) &&
      !player.cue.block &&
      !list[0].block
    ) {
      player.cue.eye = list[0].eye;
      player.cue.angle = list[0].angle;
      if (list[0].line) showSpeech(list[0].line);
      return;
    }
    list[0].carryPhase = continuing;
    start("drag", list);
  }
  function clearArrival() {
    approach = null;
    atCursor = false;
  }

  let gateMemory = new GateMemory();
  let monitors: ScreenInfo[] = [],
    active = choose(areas([], config.behavior.display, innerWidth, innerHeight), "auto");
  let physicalScreens = areas([], config.behavior.display, innerWidth, innerHeight);
  let peak = 0,
    lastStroke = 0,
    strokeUntil = 0;
  let press = { part: "any", mods: "", t: 0 };
  let pendingTap = 0,
    tapAt = 0,
    pendingName = "";
  function cancelTap() {
    clearTimeout(pendingTap);
    pendingTap = 0;
    pendingName = "";
  }
  function custom(key: string) {
    const scene = config.scenes[key];
    if (!scene || !scene.enabled || quitting || ["entry", "drag", "fall", "pinch"].includes(mode)) return;
    chosenScene = key;
    trigger("manual");
    if (mode !== "sleep") chosenScene = "";
  }
  function selectScreen(id?: string) {
    physicalScreens = areas(monitors, config.behavior.display, innerWidth, innerHeight);
    const target = config.behavior.display.id;
    const old = active.id;
    active = choose(physicalScreens, target === "auto" ? id || old : target);
    if (old !== active.id) x = active.left + active.width * 0.5;
    resize();
    actorEl.dataset.display = active.id;
    actorEl.dataset.floor = String(active.floor);
  }

  function resize() {
    unit = Math.min(config.petPixelHeight, active.width / 2.4, (active.height - 14) / 1.36);
    width = Math.ceil(unit * 2.78);
    height = Math.ceil(unit * 2.17);
    actorEl.style.width = width + "px";
    actorEl.style.height = height + "px";
    engine.resize(width, height);
    engine.setStage(unit, 0, active.height - 10);
    if (mode !== "drag" && mode !== "fall") y = active.floor;
  }

  function position() {
    const gif = player.gif;
    const box = engine.getBounds();
    const pad = 8,
      margin = config.physics.margin;
    const minMargin = Math.min(active.width * 0.42, unit * (0.7 + 0.0025 * player.angle)) + pad;
    const gifWidth = gif.active ? parseFloat(gif.canvas.style.width) || unit : 0;
    const top = gif.active ? parseFloat(gif.canvas.style.height) || unit : box.top;
    leftBound = active.left + margin + Math.max(minMargin, (gif.active ? gifWidth / 2 : -box.left) + pad);
    rightBound = active.right - margin - Math.max(minMargin, (gif.active ? gifWidth / 2 : box.right) + pad);
    if (rightBound <= leftBound) {
      leftBound = rightBound = active.left + active.width / 2;
    }
    if (!approach && !chase) {
      if (mode !== "entry" && mode !== "leave") x = clamp(x, leftBound, rightBound);
      y = clamp(y, Math.min(active.floor, active.top + top + pad), active.floor);
    }
    actorEl.style.transform =
      "translate3d(" + Math.round(x - width / 2) + "px," + Math.round(y - height) + "px,0)";
    const gutter = Math.max(active.left - x + 142, Math.min(0, active.right - x - 142));
    bubbleEl.style.left = width / 2 + gutter + "px";
    bubbleEl.style.bottom = Math.min(y - active.top - 82, top + 14) + "px";
  }

  function silence() {
    bubbleTimers.forEach((t) => clearTimeout(t));
    bubbleTimers = [];
    bubbleEl.hidden = true;
  }
  function showSpeech(rawLine: string) {
    silence();
    if (quitting || config.quietMode || !rawLine) return;
    const parts = rawLine
      .split("//")
      .map((s) => s.trim())
      .filter(Boolean);
    const gap = manifest.dialogue.bubbleMs || 2200;
    parts.forEach((part, i) => {
      const display = () => {
        bubbleEl.textContent = part;
        bubbleEl.hidden = false;
      };
      if (i === 0) display();
      else bubbleTimers.push(window.setTimeout(display, i * gap));
    });
    bubbleTimers.push(window.setTimeout(() => (bubbleEl.hidden = true), parts.length * gap));
  }

  function start(next: Mode, cues: Cue[], index = 0) {
    if (!cues.length) {
      if (next !== "idle") idle();
      return;
    }
    if (engine.pinch.active) {
      engine.pinch.reset();
    }
    triggerPoint = cursor && { ...cursor };
    if (next !== "idle" && next !== "drag" && mode !== "pinch") silence();
    mode = next;
    actorEl.dataset.mode = next;
    engine.setShadowVisible(next !== "drag" && next !== "fall");
    player.play(cues, index);
    updateRadial();
  }
  function simple(next: Mode, source: string, hold = 0) {
    const motion = next === "walk" || next === "run" ? next : "still";
    const cue = cueFor(step("@" + source, hold, "", motion), config, form, player.duration);

    if (next === "pinch") cue.slot = "pinch";
    start(next, [cue]);
  }
  function idle() {
    clearArrival();
    if (!config.wander && sceneFor(config, "stay").enabled) {
      const cues = sequence(config, "stay", form, player.duration, gateMemory);
      if (cues.length) {
        for (const c of cues) c.motion = "still";
        if (cues.length === 1 && cues[0].clip === "Idle" && !cues[0].line && !cues[0].block) {
          cues[0].seconds = Infinity;
          cues[0].edit.loop = true;
        }
        actorEl.dataset.scene = "stay";
        start("idle", cues);
        return;
      }
    }
    // Reconsider autonomous behaviour at a cycle boundary. Staying at rest
    // never rewinds the idle animation in the middle of a gesture.
    const cue = cueFor(step("@idle"), config, form, player.duration);
    if (!config.wander) {
      cue.edit.loop = true;
      cue.seconds = Infinity;
    } else if (config.clipEdits[cue.clip]?.loop !== false) {
      cue.edit.loop = true;
      cue.seconds *= Math.max(
        1,
        Math.round(
          (config.physics.idleMin +
            Math.random() * Math.max(0, config.physics.idleMax - config.physics.idleMin)) /
            cue.seconds,
        ),
      );
    }
    start("idle", [cue]);
  }
  function sleepExit() {
    exitDebt = false;
    wakeRequested = false;
    const sleep = sceneFor(config, "sleep"),
      index = sleep.steps.findIndex((n) => n.phase === "sleepEnd");
    const steps = sleep.steps.slice();
    if (index >= 0) steps[index] = { ...steps[index], hold: 0, rounds: undefined };
    const end =
      index < 0
        ? cueFor(step("@sleepEnd"), config, form, player.duration, "sleepEnd")
        : compile({ ...sleep, steps }, [index], "sleep", config, form, player.duration)[0];
    start("sleep", [end]);
  }
  function requestExit() {
    cocoa.cancel();
    if (quitting) return;
    quitting = true;
    queued = null;
    closeRadial();
    silence();
    release();
    if (mode === "sleep") wake();
    else if (!["fall", "land", "impact", "leave"].includes(mode)) finish();
  }
  function finish() {
    if (exitDebt) {
      sleepExit();
      return;
    }
    if (quitting) {
      player.heading.dir = 1;
      simple("leave", "leave", Infinity);
      return;
    }
    if (queued) {
      const id = queued;
      queued = null;
      trigger(id);
      return;
    }
    idle();
  }
  function wake(after: Trigger | null = null) {
    queued = after;
    const slot = player.cue.slot;
    if (slot === "sleepStand") finish();
    else if (slot === "sleepStart") wakeRequested = true;
    else if (slot !== "sleepEnd") sleepExit();
  }
  function trigger(id: Trigger) {
    if (chase || quitting || mode === "entry" || mode === "drag" || mode === "fall") return;
    if (mode === "sleep") {
      wake(id === "sleep" ? null : id);
      return;
    }
    if (exitDebt) {
      queued = id;
      return;
    }
    const scene = sceneFor(config, id);
    if (!scene.enabled && scene.muted && !chosenScene) {
      if (id === "roam") idle();
      return;
    }
    if (id === "manual" && chosenScene) {
      const key = chosenScene,
        chosen = config.scenes[key];
      chosenScene = "";
      if (chosen) {
        const list = sequence(config, key, form, player.duration, gateMemory, { exact: true });
        if (list.length) {
          actorEl.dataset.scene = key;
          start(id, list);
          return;
        } else {
          idle();
          return;
        }
      }
    }
    if (config.behavior.hidden.includes(id) && !config.links[id]) {
      if (id === "roam") idle();
      return;
    }
    if (scene.enabled && scene.steps.length) {
      if (id === "click" || id === "rapid") silence();
      if (id === "sleep") {
        silence();
        wakeRequested = false;
      }
      const cues = plan(id, config, form, player.duration, gateMemory);
      if (!cues.length) {
        idle();
        return;
      }
      if (id === "roam" && cues.some((c) => c.block?.id === "ask")) {
        if (performance.now() < nextAsk) {
          idle();
          return;
        }
        nextAsk = performance.now() + 60000;
      }
      actorEl.dataset.scene = config.links[id] || id;
      start(id, cues);
      return;
    }
    switch (id) {
      case "ask":
        idle();
        break;
      case "pat":
        simple("happy", "happy");
        break;
      case "rapid":
        simple("shock", "shock");
        break;
      case "impact":
        simple("impact", "landHeavy");
        break;
      case "click":
        simple("click", "happy");
        break;
      case "roam":
        idle();
        break;
      default:
        idle();
    }
  }
  player.onStep = (cue, index) => {
    sounds.begin();
    approach = null;
    if (cue.motion === "cursor" || cue.motion === "project") travel(cue);
    actorEl.dataset.event = cue.wait?.kind || "";
    actorEl.dataset.playId = String(Number(actorEl.dataset.playId || 0) + 1);
    if (mode === "sleep" && cue.slot === "sleepLoop" && wakeRequested) {
      sleepExit();
      return;
    }
    if (quitting && mode === "impact" && index > 0) {
      finish();
      return;
    }
    if (flight && !player.continuingJump) {
      if (mode !== "drag" && mode !== "fall") y = active.floor;
      flight = null;
      shadow.hidden = true;
      engine.setShadowVisible(mode !== "drag" && mode !== "fall");
    }
    if (player.jumping && !flight) {
      const wanted = config.physics.jumpTravel;
      const room = (dir: number) => (dir === 1 ? rightBound - x : x - leftBound);
      if (room(player.heading.dir) < wanted && room(-player.heading.dir) > room(player.heading.dir))
        player.heading.dir = player.heading.dir === 1 ? -1 : 1;
      flight = {
        start: x,
        dx: player.heading.dir * Math.min(wanted, Math.max(0, room(player.heading.dir))),
        prev: 0,
      };
    }
    actorEl.dataset.clip = cue.clip;
    actorEl.dataset.step = String(index);
    actorEl.dataset.seconds = String(cue.seconds);
    actorEl.dataset.cycles = String(cue.cycles || 1);
    if (cue.voice) {
      actorEl.dataset.language = cue.voice.lang;
    } else delete actorEl.dataset.language;
    if (cue.line || cue.voice) showSpeech(cue.line);
    else if (mode === "click" || mode === "rapid") silence();
  };
  player.onEnd = () => {
    if (mode === "idle" && config.wander && pointer === null && radialEl.hidden) trigger("roam");
    else finish();
  };
  player.onError = showSpeech;

  function interrupt() {
    if ((mode === "sleep" && player.index >= 1) || ["SleepStart", "SleepLoop"].includes(player.cue?.clip))
      exitDebt = true;
    queued = null;
    wakeRequested = false;
    silence();
    cancelTap();
    clearArrival();
    clicks = [];
    rub = [];
  }
  function lift() {
    interrupt();
    vx = vy = 0;
    canvasEl.classList.add("dragging");
    strokeUntil = 0;
    lastStroke = 0;
    draggingKey = "";
    lastStroke = 1;
    strokeUntil = performance.now() + 360;
    carry(true);
  }
  function land() {
    y = active.floor;
    vx = vy = 0;
    const id = dropTier(peak, config.behavior.drop);
    actorEl.dataset.drop = id;
    actorEl.dataset.fallHeight = String(Math.round(peak));
    const scene = sceneFor(config, id);
    if (scene.enabled && scene.steps.length) start(id, plan(id, config, form, player.duration, gateMemory));
    else finish();
  }

  async function applyConfig(next: PetRuntimeConfig) {
    if (quitting || JSON.stringify(next) === JSON.stringify(config)) return;
    if (mode === "pinch") {
      release();
      engine.pinch.reset();

      finish();
    }
    const modulesChanged = JSON.stringify(config.modules) !== JSON.stringify(next.modules);
    const changeForm = next.formId !== config.formId;
    const variant = next.variantId !== config.variantId;
    const edit =
      JSON.stringify([
        next.slotOverrides,
        next.clipEdits,
        next.slices,
        next.links,
        next.scenes,
        next.gifs,
      ]) !==
      JSON.stringify([
        config.slotOverrides,
        config.clipEdits,
        config.slices,
        config.links,
        config.scenes,
        config.gifs,
      ]);
    const changedWander = next.wander !== config.wander;
    const retarget = JSON.stringify(next.behavior.display) !== JSON.stringify(config.behavior.display);
    const size = next.petPixelHeight !== config.petPixelHeight;
    if (edit || JSON.stringify(next.behavior) !== JSON.stringify(config.behavior)) {
      gateMemory.clear();
      cancelTap();
      clicks = [];
      nextRapid = 0;
    }
    if (changeForm) await engine.loadPackForm(manifest, next.formId, next.variantId);
    else if (variant) await engine.applyVariant(next.variantId);
    if (modulesChanged || changeForm) await engine.installMotions(next.modules);
    if (JSON.stringify(config.care) !== JSON.stringify(next.care)) scheduleCare(next);
    config = next;
    events.reset(primary, master.roster.fruitKey);
    sounds.begin();
    form = manifest.forms.find((f) => f.id === config.formId) ?? manifest.forms[0];
    engine.applyStyle(config);
    if (config.quietMode) silence();
    if (size || retarget) selectScreen();
    if (
      changeForm ||
      modulesChanged ||
      edit ||
      (mode === "idle" && changedWander) ||
      (!config.wander && ["walk", "run", "roam", "ask"].includes(mode))
    ) {
      if (mode === "entry") simple("entry", "entry", Infinity);
      else if (mode === "sleep" && player.index >= 1) sleepExit();
      else if (mode !== "fall" && mode !== "drag" && mode !== "pinch") finish();
      else if (mode === "drag") {
        draggingKey = "";
        carry(!!lastStroke);
      } else simple(mode, mode === "pinch" ? "idle" : mode, Infinity);
    }
    updateRadial();
  }
  let pipeline = Promise.resolve();
  function update(next: PetRuntimeConfig, send = false) {
    pipeline = pipeline
      .then(async () => {
        if (life.signal.aborted) return;
        busy = true;
        await applyConfig(next);
        if (life.signal.aborted) return;
        if (send) {
          if (family(master.formId) === family(config.formId)) master = { ...config, roster: master.roster };
          else master.roster.profiles[family(config.formId)] = config;
          await broadcastConfig(master);
        }
      })
      .catch((e) => showSpeech("设置未能应用 " + String(e)))
      .finally(() => (busy = false));
    return pipeline;
  }

  function hit(cx: number, cy: number) {
    if (quitting || chase || !ready) return false;
    if (player.gif.active) return player.gif.hit(cx, cy);
    const box = engine.getBounds();
    if (cx < x + box.left || cx > x + box.right || cy < y - box.top || cy > y - box.bottom) return false;
    return engine.hitTestClientPoint(cx, cy);
  }
  function passthrough(force = false) {
    dispatch(cursor, force);
  }

  function updateRadial() {
    radialEl.querySelector('[data-action="wander"]')!.classList.toggle("active", !config.wander);
    radialEl.querySelector('[data-action="wander"] small')!.textContent = config.wander
      ? "原地陪伴"
      : "恢复活动";
  }
  function closeRadial() {
    radialEl.hidden = true;
    passthrough(true);
  }
  canvasEl.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (pointer !== null || !hit(e.clientX, e.clientY)) return;
    const direct = response(config, "right", modifiers(e), engine.regionAt(e.clientX, e.clientY) || "any");
    if (direct) {
      custom(direct);
      return;
    }
    radialEl.style.left = clamp(e.clientX, active.left + 148, active.right - 148) + "px";
    radialEl.style.top = clamp(e.clientY, active.top + 144, active.floor - 144) + "px";
    radialEl.hidden = false;
    rub = [];
    updateRadial();
    passthrough(true);
  });
  // Leaving the wheel restores click-through immediately. Otherwise a popup
  // could keep intercepting clicks intended for other desktop applications.
  onWindow("pointermove", (e) => {
    if (radialEl.hidden) return;
    const dx = e.clientX - parseFloat(radialEl.style.left);
    const dy = e.clientY - parseFloat(radialEl.style.top);
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 172) closeRadial();
  });
  onWindow(
    "pointerdown",
    (e) => {
      if (!radialEl.hidden && !radialEl.contains(e.target as Node)) {
        closeRadial();
        e.stopPropagation();
      }
    },
    true,
  );
  async function quick(act: string) {
    if (act === "exit") {
      requestExit();
      return;
    }
    if (busy || quitting) return;
    if (act === "studio") {
      localStorage.setItem("apet.focus", JSON.stringify({ key: family(config.formId), at: Date.now() }));
      await tauriOpenStudio();
      return;
    }
    if (act === "manual" || act === "sleep") {
      trigger(act);
      return;
    }
    const next = { ...config };
    switch (act) {
      case "variant":
        if (form.variants.length < 2) return;
        next.variantId =
          form.variants[
            (form.variants.findIndex((v) => v.id === config.variantId) + 1) % form.variants.length
          ].id;
        break;
      case "form":
        const siblings = manifest.forms.filter((f) => family(f.id) === family(form.id));
        if (siblings.length < 2) return;
        next.formId = siblings[(siblings.indexOf(form) + 1) % siblings.length].id;
        break;
      case "library":
        return;
      case "outline":
        next.outlineEnabled = !config.outlineEnabled;
        break;
      case "wander":
        next.wander = !config.wander;
        break;
      default:
        return;
    }
    await update(next, true);
  }
  radialEl.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-action]");
    if (!btn) return;
    closeRadial();
    void quick(btn.dataset.action!);
  });

  canvasEl.addEventListener("pointerdown", (e) => {
    if (mode === "pinch" && !e.ctrlKey) return;
    if (mode === "entry" || pointer !== null || busy || !hit(e.clientX, e.clientY)) return;
    press = {
      part: player.gif.active ? "any" : engine.regionAt(e.clientX, e.clientY) || "any",
      mods: modifiers(e),
      t: e.timeStamp,
    };
    if (e.button === 1) {
      e.preventDefault();
      const key = response(config, "middle", press.mods, press.part);
      if (key) custom(key);
      return;
    }
    if (e.button !== 0) return;
    pointer = e.pointerId;
    rub = [];
    origin = { x: e.clientX, y: e.clientY, px: x, py: y };
    sample = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    canvasEl.setPointerCapture(pointer);
    passthrough(true);
    if (mode === "fall") {
      lift();
      return;
    }
    if (press.mods === "Ctrl" && !player.gif.active && mode !== "sleep") {
      const part = engine.grab(e.clientX, e.clientY, config.game);
      if (!part) return;
      interrupt();
      player.setPaused(true);
      mode = "pinch";
      actorEl.dataset.mode = mode;
      actorEl.dataset.part = part;
      canvasEl.classList.add("pinching");

      pinchPath = sceneFor(config, "pinch").enabled
        ? sequence(config, "pinch", form, player.duration, gateMemory, { part })
        : [];
      // Draw once at contact. The corresponding pose plays after the spring settles.
      const head = pinchPath[0];
      if (head?.line) {
        showSpeech(head.line);
        head.line = "";
        delete head.voice;
      }
    }
  });
  canvasEl.addEventListener("pointermove", (e) => {
    const cx = e.clientX,
      cy = e.clientY,
      now = e.timeStamp;
    if (pointer !== null) {
      if (pointer !== e.pointerId) return;
      const dx = cx - origin.x,
        dy = cy - origin.y;
      if (!(e.buttons & 1)) return;
      if (mode === "pinch") {
        engine.pinch.move(dx, dy);
        return;
      }
      if (mode !== "drag" && Math.hypot(dx, dy) > 8) lift();
      if (mode === "drag") {
        if (config.behavior.display.id === "auto") {
          const where = choose(physicalScreens, "auto", cx, cy);
          if (where.id !== active.id) selectScreen(where.id);
        }
        const nowMs = performance.now();
        if (cx !== sample.x || cy !== sample.y) {
          strokeUntil = nowMs + 340;
          if (!lastStroke) {
            carry(true);
            lastStroke = 1;
          }
        }
        x = origin.px + dx;
        y = origin.py + dy;
        position();
        const ms = now - sample.t;
        if (ms >= 10) {
          const { throwGain, throwLimit } = config.physics;
          vx = clamp(((cx - sample.x) * throwGain * 10) / ms, -throwLimit, throwLimit);
          vy = clamp(((cy - sample.y) * throwGain * 10) / ms, -throwLimit, throwLimit);
          sample = { x: cx, y: cy, t: now };
        }
      }
      return;
    }
    if (
      !radialEl.hidden ||
      now < nextRub ||
      (!["idle", "walk", "run", "sleep", "roam", "ask"].includes(mode) &&
        !player.cue?.wait &&
        player.cue?.clip !== "AskPat") ||
      !hit(cx, cy)
    ) {
      rub = [];
      return;
    }
    rub = rub.filter((p) => now - p.t < 1200);
    const last = rub.at(-1);
    const dist = last ? Math.hypot(last.x - cx, last.y - cy) : 0;
    if (last && dist < 2) return;
    if (last && (now - last.t > 380 || dist > 100)) rub = [];
    rub.push({ x: cx, y: cy, t: now });
    if (rub.length < 5) return;
    const a = rub[0];
    let len = 0,
      far = 0,
      back = 0;
    for (let i = 1; i < rub.length; i++) {
      const b = rub[i],
        p = rub[i - 1];
      len += Math.hypot(b.x - p.x, b.y - p.y);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      far = Math.max(far, d);
      back = Math.max(back, far - d);
    }
    if (len >= 90 && back >= 8 && far >= 20) {
      rub = [];
      nextRub = now + 3000;
      if (!answer("rub") && !player.cue?.block) trigger("pat");
    }
  });
  function release(e?: PointerEvent) {
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    const id = pointer;
    pointer = null;
    if (canvasEl.hasPointerCapture(id)) canvasEl.releasePointerCapture(id);
    canvasEl.classList.remove("pinching", "dragging");
    if (mode === "pinch") {
      engine.pinch.release();
      if (e?.type !== "pointerup") {
        engine.pinch.reset();
        finish();
      }
    } else if (mode === "drag") {
      if (!e || e.type !== "pointerup" || e.timeStamp - sample.t > 75) vx = vy = 0;
      peak = Math.max(0, active.floor - y);
      if (peak > config.physics.snap || vy < -150) simple("fall", "fall", Infinity);
      else land();
    } else if (e?.type === "pointerup") {
      if (mode === "sleep") wake();
      else if (["SleepStart", "SleepLoop"].includes(player.cue?.clip)) sleepExit();
      else if (answer("tap")) {
        return;
      } else if (player.cue?.block) {
        return;
      } else {
        const now = e.timeStamp,
          m = press.mods,
          part = press.part,
          rule = config.behavior.rapid;
        const hold = response(config, "hold", m, part, "", now - press.t);
        const dbl = response(config, "double", m, part),
          single = response(config, "click", m, part);
        if (hold) {
          cancelTap();
          custom(hold);
        } else if (dbl && pendingName === dbl && now - tapAt < 350) {
          cancelTap();
          custom(dbl);
        } else {
          const fresh = !clicks.length || now - clicks.at(-1)! > Math.min(345, rule.window);
          if (!m && now >= nextRapid)
            clicks = (fresh ? [] : clicks.filter((t) => now - t < rule.window)).concat(now);
          else clicks = [];
          if (
            clicks.length >= rule.taps &&
            now >= nextRapid &&
            !config.behavior.hidden.includes("rapid") &&
            !sceneFor(config, "rapid").muted
          ) {
            cancelTap();
            clicks = [];
            nextRapid = now + rule.cooldown;
            silence();
            trigger("rapid");
          } else {
            const fire = () => {
              if (single) custom(single);
              else if (!m && mode !== "impact" && mode !== "rapid") trigger("click");
            };
            cancelTap();
            const group = !m && !config.behavior.hidden.includes("rapid") && !sceneFor(config, "rapid").muted;
            if (!group || (clicks.length === 1 && now >= nextRapid && mode !== "rapid")) fire();
            if (dbl) {
              pendingName = dbl;
              tapAt = now;
              pendingTap = window.setTimeout(cancelTap, 350);
            }
          }
        }
      }
    }
    passthrough(true);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    canvasEl.addEventListener(type, release);
  onWindow("blur", () => {
    release();
    closeRadial();
  });
  onWindow("keydown", (e) => {
    if (chase || cocoa.aiming || e.defaultPrevented) return;
    if (primary && !e.repeat && !e.isComposing) {
      const name = response(config, "key", modifiers(e), "any", e.code);
      if (name && config.scenes[name]?.gesture?.global && isTauriEnv()) return;
      if (name) {
        e.preventDefault();
        custom(name);
        return;
      }
    }
    if (e.key === "Escape") {
      release();
      closeRadial();
    }
  });
  onWindow("resize", () => {
    if (!isTauriEnv()) monitors = [];
    selectScreen();
  });

  function tick(now: number) {
    if (life.signal.aborted) return;
    // Static companions use 20 Hz. Keep motion, grabs and throws responsive.
    const passive = mode === "idle" || mode === "sleep";
    const multi = controllers.length > 1;
    const power = master.roster.quality;
    const interval = !multi
      ? 0
      : power === "economy"
        ? passive
          ? 65
          : 40
        : power === "smooth"
          ? passive
            ? 31
            : 15
          : passive
            ? 48
            : 30;
    const dpr = Math.min(
      devicePixelRatio || 1,
      !multi || power === "smooth" ? 1.35 : power === "economy" ? 0.85 : 1,
    );
    if (engine.renderer.getPixelRatio() !== dpr) {
      engine.renderer.setPixelRatio(dpr);
      engine.resize(width, height);
    }
    if (now - lastFrame < interval && !exited && pointer === null) {
      requestAnimationFrame(tick);
      return;
    }
    const dt = clamp((now - lastFrame) / 1000, 0, controllers.length > 1 ? 0.09 : 0.05);
    lastFrame = now;
    if (exited) return;
    if (!busy) {
      if (mode === "drag" && lastStroke && now > strokeUntil) {
        carry(false);
        lastStroke = 0;
      }
      if (chase) {
        const dx = chase.x - x,
          dy = chase.y - y;
        const dist = Math.hypot(dx, dy),
          pace = Math.max(90, config.physics.run) * dt;
        if (dist > 0) {
          x += dx * Math.min(1, pace / dist);
          y += dy * Math.min(1, pace / dist);
        }
        if (!chase.arrived && dist <= pace + 0.1) {
          chase.arrived = true;
          const c = cueFor(step("Idle"), config, form, player.duration);
          c.seconds = Infinity;
          c.edit.loop = true;
          start("fetch", [c]);
        }
      } else if (mode === "entry" || mode === "leave") {
        if (!player.loading && radialEl.hidden)
          x +=
            dt *
            (mode === "entry" ? config.physics.entry : config.physics.exit) *
            player.heading.travelFactor(player.angle);
        if (
          mode === "entry" &&
          x >=
            leftBound +
              ((rightBound - leftBound) *
                (arrival === 0 ? config.physics.goal : (config.physics.goal + (arrival * 100) / 3) % 100)) /
                100
        )
          finish();
        if (mode === "leave" && x >= active.right + width / 2) {
          exited = true;
          actorEl.hidden = true;
          actorEl.dataset.mode = "exited";
          void tauriQuitApp();
          return;
        }
      } else if (mode === "fall") {
        vy += config.physics.gravity * dt;
        y += vy * dt;
        x += vx * dt;
        if ((x <= leftBound && vx < 0) || (x >= rightBound && vx > 0)) vx *= -config.physics.bounce / 100;
        peak = Math.max(peak, active.floor - y);
        if (y >= active.floor) land();
        else if (y < active.top + unit * 1.1 && vy < 0) vy = 0;
      } else if (!approach && pointer === null && radialEl.hidden) {
        const dx = player.distance(dt, 260);
        x += dx;
        if (leftBound + 6 < rightBound) {
          if (dx < 0 && x <= leftBound) player.heading.dir = 1;
          if (dx > 0 && x >= rightBound) player.heading.dir = -1;
        }
      }
      if (quitting && mode === "impact" && player.elapsed > 5) finish();
      player.update(dt);
      if (player.cue?.block && !player.waiting && player.elapsed >= player.cue.wait!.seconds)
        player.resolve(player.cue.wait!.kind === "delay", form, gateMemory);
      if (approach) {
        const p = clamp(player.elapsed / approach.time, 0, 1),
          t = p * p * (3 - 2 * p);

        x = approach.x + approach.dx * t;
        y = approach.y + approach.dy * t;
      } else if (!chase && !atCursor && mode !== "drag" && mode !== "fall" && !flight && y < active.floor)
        y = Math.min(active.floor, y + dt * 760);
      actorEl.dataset.x = String(x);
      actorEl.dataset.elapsed = String(player.elapsed);
      sounds.tick();
      if (flight && player.jumping) {
        const phase = player.jumpProgress;
        if (phase < flight.prev) {
          flight.start = x;
          const r = rightBound - x,
            l = x - leftBound;
          if ((player.heading.dir === 1 ? r : l) < config.physics.jumpTravel)
            player.heading.dir = r >= l ? 1 : -1;
          flight.dx =
            player.heading.dir *
            Math.min(config.physics.jumpTravel, Math.max(0, player.heading.dir === 1 ? r : l));
        }
        flight.prev = phase;
        x = flight.start + phase * flight.dx;
        const clearance = Math.max(
          0,
          active.floor - active.top - unit * (player.tallFlight ? 1.8 : 1.35) - 10,
        );
        const lift = Math.min(config.physics.jumpHeight, clearance) * 4 * phase * (1 - phase);
        y = active.floor - lift;
        shadow.hidden = lift < 2;
        Object.assign(shadow.style, {
          left: x + "px",
          top: active.floor - 5 + "px",
          width: unit * 0.62 + "px",
          height: Math.max(5, unit * 0.047) + "px",
          opacity: String(0.3 / (1 + lift / unit)),
        });
        engine.setShadowVisible(lift < 2);
      } else if (!shadow.hidden) shadow.hidden = true;
      actorEl.dataset.lift = String(Math.round(active.floor - y));
      if (mode === "pinch" && pointer === null && !engine.pinch.active) {
        delete actorEl.dataset.part;
        const list = pinchPath;
        pinchPath = [];
        if (list.length) {
          actorEl.dataset.scene = "pinch";
          start("happy", list);
        } else finish();
      }
      actorEl.dataset.eye = String(player.eye);
      if (player.gif.active) player.gif.layout(unit, unit * 1.65, 6, player.heading.dir);
      position();
      passthrough();
    }
    requestAnimationFrame(tick);
  }

  let nextCare = 0;
  function scheduleCare(profile = config) {
    const { min, max } = profile.care;
    nextCare = performance.now() + 60000 * Math.max(0.1, min + Math.random() * Math.max(0, max - min));
    actorEl.dataset.careAt = String(nextCare);
  }
  function careTick() {
    events.clock();
    if (
      performance.now() < nextCare ||
      busy ||
      quitting ||
      pointer !== null ||
      !radialEl.hidden ||
      !bubbleEl.hidden ||
      mode !== "idle" ||
      player.cue.block ||
      player.loading
    )
      return;
    const s = sceneFor(config, "care");
    scheduleCare();
    if (!config.quietMode && s.enabled && !s.muted) trigger("care");
  }
  let lastFrame = performance.now();
  async function boot() {
    manifest = await (sharedPack ??= fetchManifest(config.packId));
    if (life.signal.aborted) return;
    form = manifest.forms.find((f) => f.id === config.formId) ?? manifest.forms[0];
    const off = await watch((items) => {
      monitors = items;
      selectScreen();
    }).catch(() => selectScreen());
    if (off) cleanups.push(off);
    if (life.signal.aborted) return;
    await engine.loadPackForm(manifest, form.id, config.variantId);
    if (life.signal.aborted) return;
    const moduleErrors = await engine.installMotions(config.modules);
    if (life.signal.aborted) return;
    if (moduleErrors.length) showSpeech("部分动作模块缺失，请在工作室检查。");
    x = active.left - unit * 0.9;
    engine.applyStyle(config);
    player.heading.dir = 1;
    player.heading.yaw = config.viewAngle;
    simple("entry", "entry", Infinity);
    position();

    if (isTauriEnv()) {
      const { listen: subscribe } = await import("@tauri-apps/api/event");
      async function listen<T>(name: string, cb: (event: { payload: T }) => void) {
        cleanups.push(
          await subscribe<T>(name, (e) => {
            if (!life.signal.aborted) cb(e);
          }),
        );
      }
      await listen<{ x: number; y: number }>("pet-cursor-screen", (ev) => {
        cursor = ev.payload;
        passthrough();
      });
      await listen<[number, number]>("desktop-empty-click", (e) => {
        if (!primary) return;
        const [x, y] = e.payload;
        cursor = { x, y };
        events.blank(x, y);
      });
      await listen<string>("scene-hotkey", (e) => {
        if (!primary) return;
        if (e.payload === "@cocoa") {
          toss();
          return;
        }
        if (!chase && config.scenes[e.payload]?.gesture?.global) custom(e.payload);
      });
      await listen<string>("scene-warning", (e) => primary && showSpeech(e.payload));
      await listen<boolean>("pet-passthrough-lock", (ev) => {
        lock = ev.payload;
        if (lock) cocoa.cancel();
        if (ev.payload) {
          release();
          closeRadial();
        } else passthrough(true);
      });
      await listen<string>(
        "pet-quick-action",
        (ev) => primary && void quick(ev.payload.replace("toggle-", "")),
      );
    }
    if (!isTauriEnv()) {
      onWindow(
        "pointermove",
        (e) => {
          cursor = { x: e.clientX, y: e.clientY };
          if (primary) passthrough(true);
        },
        true,
      );
      onWindow("pointerdown", (e) => {
        if (!primary) return;
        if (
          e.button === 0 &&
          radialEl.hidden &&
          !controllers.some((a) => a.hit(e.clientX, e.clientY)) &&
          !(e.target as HTMLElement).closest("button,#browserHint")
        ) {
          cursor = { x: e.clientX, y: e.clientY };
          events.blank(e.clientX, e.clientY);
        }
      });
    }
    if (life.signal.aborted) return;
    ready = true;
    events.reset(primary, master.roster.fruitKey);
    scheduleCare();
    const care = window.setInterval(careTick, 1000);
    cleanups.push(() => clearInterval(care));
    lastFrame = performance.now();
    requestAnimationFrame(tick);
  }
  pipeline = boot().catch((err) => {
    console.error(err);
    bubbleEl.textContent = "启动失败 " + String(err);
    actorEl.style.transform = "translate(20px,100px)";
    bubbleEl.hidden = false;
  });
  onWindow("storage", (evt) => {
    if (
      !ready ||
      chase ||
      evt.key !== "apet.demo" ||
      !evt.newValue ||
      busy ||
      quitting ||
      ["entry", "drag", "fall", "pinch"].includes(mode)
    )
      return;
    const msg = JSON.parse(evt.newValue);
    if (family(config.formId) !== msg.key || !Object.hasOwn(config.scenes, msg.scene)) return;
    if (msg.scene === "manual") {
      trigger("manual");
      return;
    }
    chosenScene = msg.scene;
    trigger("manual");
    if (mode !== "sleep") chosenScene = "";
  });
  const lead = (flag: boolean) => {
    if (primary === flag) return;
    primary = flag;
    for (const el of [host, ...host.querySelectorAll<HTMLElement>("[data-role]")]) {
      if (flag) el.id = el.dataset.role!;
      else el.removeAttribute("id");
    }
    shadow.id = flag ? "jumpShadow" : "";
    if (ready) events.reset(flag, master.roster.fruitKey);
  };
  const dispose = () => {
    life.abort();
    exited = true;
    ready = false;
    silence();
    cancelTap();
    host.remove();
    shadow.remove();
    sounds.dispose();
    void pipeline.finally(() => {
      for (const release of cleanups) release();
      player.gif.hide();
      engine.dispose();
      canvasEl.width = canvasEl.height = 1;
    });
  };
  return {
    arrival,
    rebind: () => {
      if (ready && primary) events.reset(true, master.roster.fruitKey);
    },
    runner: {
      ready: () => ready && !quitting && !busy && pointer === null && radialEl.hidden && mode !== "pinch",
      screens: () => physicalScreens,
      spot: () => ({ x, y, size: unit, speed: Math.max(90, config.physics.run), arrived: !!chase?.arrived }),
      start: (point, screen) => {
        interrupt();
        exitDebt = false;
        vx = vy = 0;
        const own = physicalScreens.find((m) => m.id === screen.id) ?? screen;
        const margin = Math.min(own.width * 0.45, unit * 0.99 + config.physics.margin + 10);
        const dest = clamp(point.x, own.left + margin, own.right - margin);
        player.heading.dir = dest >= x ? 1 : -1;
        chase = { x: dest, y: own.floor, screen: own, arrived: false };
        delete actorEl.dataset.prize;
        const c = cueFor(step("@run", 0, "", "run"), config, form, player.duration);
        c.seconds = Infinity;
        c.edit.loop = true;
        c.angle = Math.max(48, config.viewAngle);
        start("fetch", [c]);
      },
      end: (won) => {
        if (!chase) return;
        active = !chase.arrived || won === undefined ? choose(physicalScreens, "auto", x, y) : chase.screen;
        actorEl.dataset.display = active.id;
        actorEl.dataset.floor = String(active.floor);
        chase = undefined;
        const lastHeight = y;
        resize();
        y = Math.min(lastHeight, active.floor);
        if (won === undefined) {
          finish();
          return;
        }
        actorEl.dataset.prize = won ? "won" : "miss";
        const key = won ? "Happy" : "Sad";
        const c = cueFor(
          step(player.duration(key) > 0 ? key : won ? "@happy" : "@sad"),
          config,
          form,
          player.duration,
        );
        c.line = textFor(config, won ? "fruitWin" : "fruitMiss");
        start("prize", [c]);
      },
    },
    key: family(initial.formId),
    canvas: canvasEl,
    hit,
    captured: () => pointer !== null || !radialEl.hidden,
    update,
    dispose,
    lead,
  };
}

let sharedPack: Promise<PetManifest> | undefined;
const template = document.getElementById("petRoot")!;
template.remove();
function reconcile(next: PetRuntimeConfig) {
  const rekey = master.roster.fruitKey !== next.roster.fruitKey;
  cocoa.cancel();
  master = next;
  const lineup = actors(next).filter((k) => profileFor(next, k));
  for (const a of [...controllers])
    if (!lineup.includes(a.key)) {
      controllers.splice(controllers.indexOf(a), 1);
      a.dispose();
    }
  for (const [slot, key] of lineup.entries()) {
    const profile = personal(profileFor(next, key)),
      actor = controllers.find((a) => a.key === key);
    if (actor) {
      actor.lead(slot === 0);
      if (rekey) actor.rebind();
      void actor.update(profile);
      continue;
    }
    const host = template.cloneNode(true) as HTMLElement;
    for (const el of [host, ...host.querySelectorAll<HTMLElement>("[id]")]) {
      el.classList.add(el.id);
      el.dataset.role = el.id;
      if (slot) el.removeAttribute("id");
    }
    document.body.append(host);
    controllers.push(mount(host, profile, slot));
  }
  if (!lineup.length && isTauriEnv()) {
    void import("@tauri-apps/api/core").then(({ invoke }) =>
      invoke("configure_triggers", { keys: [], blank: false }),
    );
  }
  document.body.dataset.active = String(controllers.length);
  dispatch(null, true);
}
reconcile(master);
void listenConfigSync(reconcile);
if (isTauriEnv())
  void import("@tauri-apps/api/event").then(({ listen }) =>
    listen<string>("pet-quick-action", (ev) => {
      if (!controllers.length && ev.payload === "exit") void tauriQuitApp();
    }),
  );
