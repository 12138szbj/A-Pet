import { switchLines, persona, textFor, tune, tuneParts } from "../shared/lines";
import { readPinch } from "../shared/rules";
import { Portal, poster } from "./portal";
import { Field } from "./field";
import { palette, theme } from "./today";
import {
  archivedIssue,
  family,
  actors,
  populate,
  profileFor,
  swapFire,
  promote,
  mergeQuickChanges,
} from "../shared/companions";
import { installProject } from "./project";
import { installSplitters } from "./split";
import { soundPanel } from "./soundPanel";
import { DraftHistory, installCommands } from "./commands";
import { readLayers, readRotations, saveMotion, type Candidate } from "../shared/motions";
import { MonitorPanel } from "./monitors";
import { dropTier } from "../shared/behavior";
import { durationOf, rateAt } from "../shared/tempo";
import { TempoEditor } from "./tempoEditor";
import { Preferences } from "./preferences";
import { Player } from "../shared/player";
import { SceneEditor } from "./scene";
import { clamp, clipEdit, sourceFor, step, triggers, type Cue, type Trigger } from "../shared/actions";
import { frameIndex, importGif } from "../shared/gif";
import "./studio.css";
import "./gallery.css";
import { Pet3DEngine } from "../shared/petEngine";
import {
  broadcastConfig,
  fetchManifest,
  listenConfigSync,
  loadSavedConfig,
  saveDraft,
  clearDraft,
  hasDraft,
} from "../shared/storage";
import {
  ClipTrimEdit,
  EYE_EXPRESSION_LABELS,
  PetManifest,
  PetRuntimeConfig,
  STANDARD_SLOT_LABELS,
} from "../shared/types";

const viewportShell = document.getElementById("viewportShell") as HTMLElement;
const canvasEl = document.getElementById("studioCanvas") as HTMLCanvasElement;
const dialTicks = document.getElementById("studioDialTicks") as unknown as SVGGElement;
const telemetryCoords = document.getElementById("telemetryCoords") as HTMLSpanElement;
const telemetryStats = document.getElementById("telemetryStats") as HTMLSpanElement;
const vpFormBadge = document.getElementById("vpFormBadge") as HTMLSpanElement;
const vpClipName = document.getElementById("vpClipName") as HTMLElement;
const vpClipMeta = document.getElementById("vpClipMeta") as HTMLSpanElement;
const timecodeText = document.getElementById("timecodeText") as HTMLSpanElement;
const rangeSummary = document.getElementById("rangeSummary") as HTMLSpanElement;
const syncToast = document.getElementById("syncToast") as HTMLSpanElement;

const btnGrid = document.getElementById("btnGrid") as HTMLButtonElement;
const btnSkeleton = document.getElementById("btnSkeleton") as HTMLButtonElement;
const btnResetCam = document.getElementById("btnResetCam") as HTMLButtonElement;
const btnPlayPause = document.getElementById("btnPlayPause") as HTMLButtonElement;
const btnJumpIn = document.getElementById("btnJumpIn") as HTMLButtonElement;
const btnJumpOut = document.getElementById("btnJumpOut") as HTMLButtonElement;
const btnStepPrev = document.getElementById("btnStepPrev") as HTMLButtonElement;
const btnStepNext = document.getElementById("btnStepNext") as HTMLButtonElement;

const formSwitcher = document.getElementById("formSwitcher") as HTMLDivElement;
const variantSwitcher = document.getElementById("variantSwitcher") as HTMLDivElement;
const currentModelTag = document.getElementById("currentModelTag") as HTMLElement;
const chkOutline = document.getElementById("chkOutline") as HTMLInputElement;
const rngOutlineWidth = document.getElementById("rngOutlineWidth") as HTMLInputElement;
const valOutlineWidth = document.getElementById("valOutlineWidth") as HTMLElement;
const outlineSwatches = document.getElementById("outlineSwatches") as HTMLDivElement;
const colorOutlineCustom = document.getElementById("colorOutlineCustom") as HTMLInputElement;
const chkCel = document.getElementById("chkCel") as HTMLInputElement;
const rngRim = document.getElementById("rngRim") as HTMLInputElement;
const eyeGrid = document.getElementById("eyeGrid") as HTMLDivElement;
const btnEyeAuto = document.getElementById("btnEyeAuto") as HTMLButtonElement;

const rngFade = document.getElementById("rngFade") as HTMLInputElement;
const valFade = document.getElementById("valFade") as HTMLElement;
const inpInTime = document.getElementById("inpInTime") as HTMLInputElement;
const inpOutTime = document.getElementById("inpOutTime") as HTMLInputElement;
const chkLoop = document.getElementById("chkLoop") as HTMLInputElement;
const chkReverse = document.getElementById("chkReverse") as HTMLInputElement;
const btnResetClip = document.getElementById("btnResetClip") as HTMLButtonElement;

const btnPickGlb = document.getElementById("btnPickGlb") as HTMLButtonElement;

const btnRestoreWolf = document.getElementById("btnRestoreWolf") as HTMLButtonElement;
const glbFileInput = document.getElementById("glbFileInput") as HTMLInputElement;
const importStatusText = document.getElementById("importStatusText") as HTMLParagraphElement;
const dropOverlay = document.getElementById("dropOverlay") as HTMLDivElement;
const rngPetHeight = document.getElementById("rngPetHeight") as HTMLInputElement;
const valPetHeight = document.getElementById("valPetHeight") as HTMLElement;

const clipSearch = document.getElementById("clipSearch") as HTMLInputElement;
const clipList = document.getElementById("clipList") as HTMLDivElement;
const clipCountBadge = document.getElementById("clipCountBadge") as HTMLElement;

const timelineTrack = document.getElementById("timelineTrack") as HTMLDivElement;
const tlRuler = document.getElementById("tlRuler") as HTMLDivElement;
const tlMaskLeft = document.getElementById("tlMaskLeft") as HTMLDivElement;
const tlMaskRight = document.getElementById("tlMaskRight") as HTMLDivElement;
const tlActiveBorder = document.getElementById("tlActiveBorder") as HTMLDivElement;
const handleIn = document.getElementById("handleIn") as HTMLButtonElement;
const handleOut = document.getElementById("handleOut") as HTMLButtonElement;
const tlPlayhead = document.getElementById("tlPlayhead") as HTMLDivElement;

const syncPetBtn = document.getElementById("syncPetBtn") as HTMLButtonElement;
const themeDark = document.getElementById("themeDark") as HTMLButtonElement;
const themeLight = document.getElementById("themeLight") as HTMLButtonElement;

// Populate 72-tick R13 Optical Ring SVG
for (let i = 0; i < 72; i++) {
  const angle = (i * 5 * Math.PI) / 180;
  const r1 = i % 6 === 0 ? 136 : 141;
  const r2 = 146;
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", (Math.cos(angle) * r1).toFixed(1));
  line.setAttribute("y1", (Math.sin(angle) * r1).toFixed(1));
  line.setAttribute("x2", (Math.cos(angle) * r2).toFixed(1));
  line.setAttribute("y2", (Math.sin(angle) * r2).toFixed(1));
  line.setAttribute("stroke", "currentColor");
  line.setAttribute("stroke-width", i % 6 === 0 ? "1.1" : "0.55");
  line.setAttribute("opacity", i % 6 === 0 ? "0.45" : "0.2");
  dialTicks.appendChild(line);
}

const engine = new Pet3DEngine(canvasEl, { transparent: true });
let manifest: PetManifest;
let config: PetRuntimeConfig = loadSavedConfig(true);
let applied = loadSavedConfig();

// 360-degree Orbit Camera State
let camYaw = 0.36; // 3/4 heroic wolf view matching rkpet.whoisnian.com screenshot!
let camPitch = 0.12;
let camDist = 2.68;
let camTargetY = 0.42;
let orbitDragging = false;

let pinchActive = false;
let showSkeleton = false;
let lastPointerX = 0;
let lastPointerY = 0;
let pinchStartX = 0;
let pinchStartY = 0;

function updateCamera(): void {
  engine.setStage(0);
  el("stageFloor").hidden = true;
  btnResetCam.setAttribute("aria-pressed", "false");
  const cp = Math.max(-0.45, Math.min(1.15, camPitch));
  camPitch = cp;
  const x = Math.sin(camYaw) * Math.cos(cp) * camDist;
  const y = camTargetY + Math.sin(cp) * camDist;
  const z = Math.cos(camYaw) * Math.cos(cp) * camDist;
  engine.camera.position.set(x, y, z);
  engine.camera.lookAt(0, camTargetY, 0);
  telemetryCoords.textContent = `YAW ${Math.round((camYaw * 180) / Math.PI)}° · PITCH ${Math.round((cp * 180) / Math.PI)}° · DIST ${camDist.toFixed(2)}`;
}

const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const button = (id: string) => el(id) as HTMLButtonElement;
const player = new Player(engine, () => config);
const form = () => manifest.forms.find((f) => f.id === config.formId) ?? manifest.forms[0];
const history6 = new DraftHistory();
const sounds = soundPanel(player, form, changed, notify);
function hushPreview() {
  sounds.stop();
  if (player.cue) player.setPaused(true);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hushPreview();
});
window.addEventListener("pagehide", hushPreview);
if ("__TAURI_INTERNALS__" in window)
  void import("@tauri-apps/api/event").then(({ listen }) => {
    void listen("studio-hidden", () => {
      hushPreview();
      document.body.dataset.suspended = "true";
    });
    void listen("studio-shown", () => {
      if (document.body.dataset.suspended) {
        delete document.body.dataset.suspended;
        window.dispatchEvent(new Event("resize"));
      }
    });
  });
const monitors = new MonitorPanel(() => config, changed);
function engineSkillLabels() {
  const phases = {
    Start: "起手",
    Loop: "循环",
    Loop1: "循环一",
    Loop2: "循环二",
    Trans: "衔接",
    End: "收招",
  };
  return [1, 2, 3, 4, 5].flatMap((i) =>
    Object.entries(phases).map(([part, label]) => ["Skill" + i + part, "技能" + i + label]),
  );
}
const clipAliases: Record<string, string> = {
  Swim: "游泳 · 快",
  SwimSlow: "游泳 · 慢",
  RideSwim: "骑乘游泳",
  Born: "登场",
  Hit1: "受击一",
  LookBase: "标准姿势",
  LookUp: "抬头",
  LookDown: "低头",
  LookLeft: "看左",
  LookRight: "看右",
  Hit1Additive: "受击叠加",
  MoveL: "左移",
  MoveR: "右移",
  SitDownLoop: "坐下循环",
  SitDownStart: "坐下",
  SitDownEnd: "起身",
  TurnL180: "左转180°",
  TurnR180: "右转180°",
  TurnL45: "左转45°",
  TurnR45: "右转45°",
  SwimIdle: "游泳待机",
  Jump: "跳跃",
  DragHold: "旧拎起",
  Attack1: "攻击一",
  Attack1Alt: "攻击一 · 派生",
  Attack1Start: "攻击一起手",
  Attack1End: "攻击一收招",
  Attack2: "攻击二",
  BossAttack1: "首领攻击",
  BossSkill1Start: "首领技能起手",
  BossSkill1End: "首领技能收招",
  Hit2: "受击二",
  Hit3: "受击三",
  JumpFall: "下落",
  ...Object.fromEntries(engineSkillLabels()),
};
const editor = new SceneEditor(player, form, changed, preview, () => player.setPaused(true), notify);
let panel = "scene",
  selected = "",
  sceneStart = -1,
  scale = 260,
  floor = 100,
  displacement = 0;
let focusClip = "",
  singlePreview: { list: Cue[]; path: number[]; library: boolean } | undefined;
let customEdits: Record<string, ClipTrimEdit> = {};
let busy = false,
  ending = false;
let alertTimer = 0;
function notify(msg: string) {
  window.clearTimeout(alertTimer);
  el("alert").textContent = msg;
  el("alert").hidden = false;
  alertTimer = window.setTimeout(() => (el("alert").hidden = true), 3500);
}
function dirty() {
  button("discard").disabled = !hasDraft();
  button("discard").classList.toggle("dirty", hasDraft());
  syncPetBtn.textContent = hasDraft() ? "● 同步到桌宠" : "同步到桌宠";
}
const quality = document.getElementById("quality") as HTMLSelectElement;
quality.onchange = () => {
  config.roster.quality = quality.value as NonNullable<PetRuntimeConfig["roster"]["quality"]>;
  changed();
};
const fruitKey = document.getElementById("fruitKey") as HTMLSelectElement;
for (const k of ["", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"])
  fruitKey.add(new Option(k ? "Ctrl + Alt + " + k : "停用", k));
fruitKey.onchange = () => {
  config.roster.fruitKey = fruitKey.value;
  changed();
};
button("tryFruit").onclick = () => {
  if (!actors(applied).length) return notify("请先在首页启动伙伴");
  localStorage.setItem("apet.throw", String(Date.now()));
};
function changed() {
  try {
    history6.record(config);
    saveDraft(config);
    if (panel === "physics" && trial === "jump" && player.cue) {
      lastJump = undefined;
      stageView([player.cue]);
    }
    dirty();
  } catch (e) {
    notify("草稿未保存，请检查本机存储空间。" + String(e));
  }
}
const lineDialog = el("lineDialog") as HTMLDialogElement,
  wordsStyle = el("wordsStyle") as HTMLInputElement;
const modeSelect = el("lineMode") as HTMLSelectElement;
const chosenMode = () => (modeSelect.value === "nsfw" ? ("nsfw" as const) : ("sfw" as const));
const sampleStyle = () => {
  const tmp = { ...config, lineMode: chosenMode(), lineStyle: wordsStyle.value.trim() },
    style = persona(tmp.formId, tmp.lineStyle);
  el("lineMatch").textContent = (style.matched ? "关键词匹配" : "沿用伙伴默认") + " · " + style.name;
  el("lineSample").replaceChildren(
    ...Object.entries({ click: "单击", ask: "求摸摸", pat: "回应", care3: "关怀" }).map(([k, v]) => {
      const p = document.createElement("p");
      p.textContent = v + "　" + textFor(tmp, k);
      return p;
    }),
  );
};
button("lineSettings").onclick = () => {
  modeSelect.value = config.lineMode ?? "sfw";
  wordsStyle.value = config.lineStyle || "";
  sampleStyle();
  lineDialog.showModal();
};
modeSelect.onchange = sampleStyle;
wordsStyle.oninput = sampleStyle;
button("lineCancel").onclick = () => lineDialog.close();
button("lineApply").onclick = () => {
  switchLines(config, chosenMode(), wordsStyle.value.trim());
  readPinch(config);
  changed();
  prefs.refresh();
  editor.hide();
  if (panel === "scene") editor.refresh();
  lineDialog.close();
  notify("已更新自动台词，可撤销或同步到桌宠");
};
function currentGif() {
  return config.gifs.find((g) => g.id === selected);
}
function edits() {
  return engine.getCustomModelLabel() ? customEdits : config.clipEdits;
}
function getClipEdit(name: string) {
  return clipEdit(edits()[name] ?? config.slices.find((v) => v.id === name)?.base, player.duration(name));
}
function saveClipEdit(name: string, edit: ClipTrimEdit) {
  edits()[name] = clipEdit(edit, player.duration(name));
  if (!engine.getCustomModelLabel()) changed();
}
function setTransport() {
  btnPlayPause.textContent = player.paused || ending ? "▶ 播放" : "❚❚ 暂停";
}
function preview(all: boolean) {
  if (busy || engine.getCustomModelLabel()) return;
  editor.refresh();
  if (!all) {
    focusClip = "";
    singlePreview = undefined;
    clipList.querySelector(".active")?.classList.remove("active");
  }
  const list = editor.audition(all);
  if (list.length && !all)
    singlePreview = { list: structuredClone(list), path: editor.path.slice(), library: false };
  if (!list.length) {
    if (all) notify("此轮未通过连线概率，或分支已停用。");
    if (!editor.nodes.length) selectClip("Idle");
    player.setPaused(true);
    setTransport();
    return;
  }
  sceneStart = 0;
  player.heading.dir = -1;
  displacement = 0;

  stageView(list);
  player.play(list);
  rangeSummary.textContent =
    all || editor.draft.steps[editor.index].pool
      ? "路径 " +
        editor.path
          .slice(0, 8)
          .map((i) => i + 1)
          .join(" → ") +
        (editor.path.length > 8 ? " …" : "")
      : "单段预览";
}
let previewPointer = 0.65,
  cursorPreview: { origin: number; dx: number } | null = null;
viewportShell.addEventListener("pointermove", (e) => {
  const r = viewportShell.getBoundingClientRect();
  previewPointer = ((e.clientX - r.left) / r.width) * 2 - 1;
});
button("editPinch").onclick = () => {
  selectPanel("scene");
  editor.switchTo("pinch");
};
player.onStep = (cue) => {
  sounds.begin();
  if ((cue.motion === "cursor" || cue.motion === "project") && panel === "scene") {
    const dest = clamp(previewPointer, -1, 1) * Math.max(10, viewportShell.clientWidth / 2 - scale);
    cursorPreview = { origin: displacement, dx: dest - displacement };
    player.heading.dir = dest > displacement ? 1 : -1;
  } else cursorPreview = null;
  ending = false;
  viewportShell.dataset.clip = cue.clip;
  viewportShell.dataset.playId = String(1 + Number(viewportShell.dataset.playId || 0));
  setTransport();
  vpClipName.textContent = player.name(cue.clip);
  vpClipMeta.textContent = cue.edit.speed + "× · " + (cue.hold ? "循环" : "单次");
  vpFormBadge.textContent = cue.clip.startsWith("gif:") ? "GIF" : engine.getCustomModelLabel() ? "GLB" : "3D";
};
player.onEnd = () => {
  if (panel === "game" && player.cue?.clip !== "Idle") {
    selectClip("Idle");
    return;
  }
  ending = true;
  setTransport();
};
player.onError = notify;
function stageView(cues: Cue[] = []) {
  const h = viewportShell.clientHeight,
    w = viewportShell.clientWidth;
  const jumping = cues.some((c) => c.motion === "jump");
  const high = cues.some((c) => ["CallOut", "Hit3", "Hit2"].includes(player.original(c.clip)));
  floor = Math.max(70, h * 0.175);
  scale = Math.min((h - floor - (h < 260 ? 22 : 60)) / (high ? 2.04 : 1.37), w * 0.41, h * 0.61);
  if (!jumping && !high && ["motion", "render", "scene"].includes(panel) && !engine.getCustomModelLabel()) {
    const fire = config.formId.startsWith("Fir_"),
      dragon = config.formId.startsWith("Gho_");
    const factor = fire ? 1.29 : 1;
    scale = Math.max(
      scale,
      Math.min(
        (h - floor - (h < 340 ? 36 : 62)) * 0.82 * factor,
        w * (dragon ? 0.48 : 0.59),
        h * 0.625 * factor,
      ),
    );
  }
  if (jumping)
    scale = Math.min(
      scale,
      Math.max(
        18,
        (h - floor - 20) / ((high ? 2.1 : 1.5) + config.physics.jumpHeight / config.petPixelHeight),
      ),
      w / (2.1 + (2 * config.physics.jumpTravel) / config.petPixelHeight),
    );
  btnResetCam.setAttribute("aria-pressed", "true");
  el("stageFloor").hidden = false;
  el("stageFloor").style.bottom = floor + "px";
  engine.setStage(scale, floor);
}
function resizeViewport() {
  if (document.body.dataset.surface !== "studio") return;
  engine.resize(viewportShell.clientWidth, viewportShell.clientHeight);
  if (btnResetCam.getAttribute("aria-pressed") === "true" || !player.cue)
    stageView(
      panel === "scene" ? [...editor.nodes, player.cue].filter(Boolean) : [player.cue].filter(Boolean),
    );
}
function selectClip(name: string) {
  if (!name || !player.duration(name)) return;
  selected = name;
  const strip = el("frames12");
  strip.replaceChildren();
  const take = player.original(name);
  if (!engine.getCustomModelLabel() && !/^(motion|gif):/.test(take)) {
    const url = poster(config, take).replace("/portraits/", "/motion-preview/");
    for (let i = 0; i < 10; i++) {
      const frame = document.createElement("span");
      frame.style.backgroundImage = 'url("' + url + '")';
      frame.style.backgroundPositionX = (i * 100) / 9 + "%";
      strip.append(frame);
    }
  }
  viewportShell.classList.remove("arrive");
  void viewportShell.offsetWidth;
  viewportShell.classList.add("arrive");
  focusClip = "";
  singlePreview = undefined;
  sceneStart = -1;
  displacement = 0;
  player.heading.dir = -1;
  const edit = getClipEdit(name);
  const dur = player.duration(name);
  const cue: Cue = {
    ...step(name),
    clip: name,
    edit,
    slot: name,
    hold: edit.loop ? Infinity : 0,
    seconds: edit.loop ? Infinity : durationOf(edit),
  };
  if (player.original(name) === "Jump") cue.motion = "jump";
  if (btnResetCam.getAttribute("aria-pressed") === "true" || currentGif()) stageView([cue]);
  player.play([cue]);
  inpInTime.value = edit.inTime.toFixed(3);
  inpOutTime.value = edit.outTime.toFixed(3);
  chkLoop.checked = edit.loop;
  chkReverse.checked = edit.reverse;
  renderRuler(dur);
  updateTrimVisuals();
  renderClipList();
  renderGif();
  button("saveTake").disabled = !!engine.getCustomModelLabel();
  el("sliceTools").hidden = !currentGif() && !config.slices.some((v) => v.id === selected);
  tempo.render();
}

function renderGif() {
  const asset = currentGif();
  el("gifControls").hidden = !asset;
  if (!asset) return;
  const edit = getClipEdit(asset.id);
  el("gifTitle").textContent = asset.label + " · " + asset.starts.length + " 帧";
  input("firstFrame").value = String(frameIndex(asset.starts, edit.inTime));
  input("lastFrame").value = String(frameIndex(asset.starts, edit.outTime - 0.00001));
  input("firstFrame").max = input("lastFrame").max = String(asset.starts.length - 1);
  input("gifDir").value = String(asset.facing);
  input("gifScale").value = asset.scale.toFixed(2);
}
function renderClipList() {
  const oldY = clipList.scrollTop;
  const restoreFocus = clipList.contains(document.activeElement);
  const legacy = Object.entries(config.slotOverrides).filter(([slot]) => !["swim", "drag"].includes(slot));
  el("legacy").hidden = !legacy.length || !!engine.getCustomModelLabel();
  el("legacyItems").replaceChildren(
    ...legacy.map(([slot, id]) => {
      const btn = document.createElement("button");
      btn.className = "mini-btn";
      btn.textContent = "恢复 " + (STANDARD_SLOT_LABELS[slot] || slot) + " · " + player.name(id);
      btn.onclick = () => {
        delete config.slotOverrides[slot];
        changed();
        renderClipList();
        notify("已恢复此处的模型动作。同步前可撤回草稿。");
      };
      return btn;
    }),
  );
  const q = clipSearch.value.trim().toLowerCase();
  const names = [
    ...(engine.getCustomModelLabel()
      ? []
      : [...config.slices.map((k) => k.id), ...config.gifs.map((g) => g.id)]),
    ...engine.getClipNames(),
  ];
  const filtered = names.filter((n) =>
    [
      player.name(n),
      clipAliases[n] || "",
      getBoundSlotForClip(n) ?? "",
      STANDARD_SLOT_LABELS[getBoundSlotForClip(n) ?? ""] ?? "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  clipCountBadge.textContent = filtered.length + "/" + names.length;
  clipList.replaceChildren();
  for (const name of filtered) {
    const b = document.createElement("button");
    b.className = "clip-item" + (name === (panel === "scene" ? focusClip : selected) ? " active" : "");
    const left = document.createElement("span");
    left.className = "clip-item-left";
    const label = document.createElement("span");
    label.className = "clip-item-name";
    label.textContent = player.name(name);
    const alias = !engine.getCustomModelLabel() && form().adapt?.[name];
    b.title = label.textContent + (alias ? " · 适配自 " + alias : "");
    left.append(label);
    const bound = getBoundSlotForClip(name);
    if (
      name.startsWith("motion:") ||
      alias ||
      bound ||
      clipAliases[name] ||
      name.startsWith("gif:") ||
      name.startsWith("slice:")
    ) {
      const tag = document.createElement("span");
      tag.className = "clip-slot-tag";
      tag.textContent = name.startsWith("motion:")
        ? "模块"
        : (clipAliases[name] ??
          (name.startsWith("slice:")
            ? "选段"
            : name.startsWith("gif:")
              ? "GIF"
              : (STANDARD_SLOT_LABELS[bound || ""] || "").split(" ")[0]));
      if (alias) tag.textContent = "适配 · " + alias;
      left.append(tag);
    }
    const time = document.createElement("span");
    time.className = "clip-dur";
    time.textContent = durationOf(getClipEdit(name)).toFixed(2) + "s";
    const original = player.original(name);
    if (!engine.getCustomModelLabel() && !/^(motion|gif):/.test(original)) {
      const picture = new Image();
      picture.loading = "lazy";
      picture.decoding = "async";
      picture.draggable = false;
      picture.src = poster(config, original);
      picture.alt = "";
      picture.onerror = () => picture.remove();
      b.append(picture);
    }
    b.append(left, time);
    if (panel === "scene") {
      editor.asset(b, name);
      b.onclick = () => {
        editor.unpick();
        previewLibrary(name, b);
      };
      b.ondblclick = () => editor.add(name);
    } else b.onclick = () => selectClip(name);
    clipList.appendChild(b);
  }
  if (restoreFocus) clipList.querySelector<HTMLElement>(".active")?.focus({ preventScroll: true });
  clipList.scrollTop = oldY;
}

function previewLibrary(name: string, b: HTMLElement) {
  const edit = getClipEdit(name);
  edit.loop = false;
  const cue: Cue = { ...step(name), clip: name, slot: name, edit, seconds: durationOf(edit) };
  if (player.original(name) === "Jump") cue.motion = "jump";
  focusClip = selected = name;
  editor.sounding = false;
  singlePreview = { list: structuredClone([cue]), path: [], library: true };
  el("sceneTrack")
    .querySelectorAll(".playing")
    .forEach((b) => b.classList.remove("playing"));
  sceneStart = -1;
  displacement = 0;
  stageView([cue]);
  player.play([cue]);
  clipList.querySelector(".active")?.classList.remove("active");
  b.classList.add("active");
}
const tempo = new TempoEditor(
  () => getClipEdit(selected),
  () => player.duration(selected),
  () => player.time,
  (edit, t) => {
    if (!selected) return;
    saveClipEdit(selected, edit);
    selectClip(selected);
    if (t !== undefined) seek(t);
  },
);
el("jumpDrop").onclick = () => {
  selectPanel("scene");
  el("fallSettings").click();
};
let trial: "walk" | "run" | "jump" | "fall" | "" = "",
  trialY = 0,
  fallSpeed = 0;
let dropHeight = 0;
function beginTrial(kind: "walk" | "run" | "jump" | "fall") {
  trial = kind;
  const clip = kind === "jump" ? "Jump" : kind === "fall" ? "JumpFall" : kind === "run" ? "Run" : "Walk";
  selectClip(clip);
  stageView([player.cue]);
  player.cue.edit.loop = true;
  player.cue.seconds = Infinity;
  player.cue.motion = kind === "fall" ? "still" : kind;
  player.play([player.cue]);
  displacement = 0;
  fallSpeed = 0;
  trialY = 0;
  if (kind === "fall") {
    engine.stageJump(0);
    scale = Math.min(160, viewportShell.clientHeight * 0.3);
    engine.setStage(scale, floor);
    dropHeight = trialY = Math.max(0, viewportShell.clientHeight - floor - scale * 1.25 - 36);
  }
}
const prefs = new Preferences(
  () => config,
  changed,
  player,
  (name) => {
    selectClip(name);
    if (name !== "Idle") {
      const c = player.cue;
      c.edit.loop = false;
      c.hold = 0;
      c.seconds = durationOf(c.edit);
      player.play([c]);
    }
  },
  applyStyleControlsFromConfig,
  beginTrial,
  notify,
);
function selectPanel(target: string) {
  if (["scene", "monitors", "game", "physics", "render"].includes(target) && engine.getCustomModelLabel()) {
    notify("请先在「导入」恢复内置模型。");
    return;
  }
  if (!manifest || busy) return;
  editor.hide();
  prefs.clear();
  trial = "";
  pinchActive = orbitDragging = false;
  engine.getPivot().position.y = 0;
  panel = target;
  quality.value = config.roster.quality ?? "balanced";
  fruitKey.value = config.roster.fruitKey ?? "F";
  document.body.dataset.panel = target;
  const graph = panel === "scene",
    dock = graph || panel === "motion" || panel === "model";
  document
    .querySelectorAll<HTMLButtonElement>(".center-pills .pill-btn")
    .forEach((b) => b.classList.toggle("active", b.dataset.panel === target));
  document
    .querySelectorAll<HTMLElement>(".insp-panel")
    .forEach((p) => (p.hidden = p.dataset.panelBody !== panel));
  const card = document.querySelector<HTMLElement>(".inspector-card")!;
  card.hidden = graph;
  card.scrollTop = 0;
  document.querySelector<HTMLElement>(".clip-bin")!.hidden = !dock;
  document.querySelector<HTMLElement>(".nle-dock")!.hidden = !dock;
  for (const item of ["sceneBar", "sceneTrack", "sceneTip", "partsBox", "toolsRow"]) el(item).hidden = !graph;
  el("trash").hidden = !graph;
  el("nleHead").hidden = graph;
  timelineTrack.hidden = graph;
  el("timelineName").textContent = "动作时间轴";
  el("timelineHint").textContent = "拖动首尾裁剪 · 双击插帧 · 拖点变速";
  clipSearch.value = "";
  prefs.refresh();
  split.restore();
  resizeViewport();
  if (panel === "monitors") monitors.render();
  if (graph) {
    renderClipList();
    preview(false);
  } else if (panel === "physics") beginTrial("walk");
  else if (panel === "monitors" || panel === "game" || panel === "render") {
    stageView();
    selectClip("Idle");
  } else if (sceneStart >= 0 || !selected) selectClip(player.cue?.clip || engine.getCurrentClipName());
  else selectClip(selected);
}

document
  .querySelectorAll<HTMLButtonElement>(".center-pills .pill-btn")
  .forEach((b) => (b.onclick = () => selectPanel(b.dataset.panel!)));
function angleControls() {
  input("viewAngle").value = String(config.viewAngle);
  el("angleText").textContent = config.viewAngle + "°";
  input("wander").checked = config.wander;
  el("presets")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach((b) => b.classList.toggle("active", Number(b.dataset.angle) === config.viewAngle));
}
function angle(value: number) {
  config.viewAngle = value;
  angleControls();
  stageView([player.cue].filter(Boolean));
  changed();
}
input("viewAngle").oninput = () => angle(+input("viewAngle").value);
el("presets")
  .querySelectorAll<HTMLButtonElement>("button")
  .forEach((b) => (b.onclick = () => angle(Number(b.dataset.angle))));
input("wander").onchange = () => {
  config.wander = input("wander").checked;
  changed();
};
function renderRuler(dur: number): void {
  tlRuler.innerHTML = "";
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const sp = document.createElement("span");
    sp.textContent = `${((dur * i) / steps).toFixed(2)}s`;
    tlRuler.appendChild(sp);
  }
}

function updateTrimVisuals(): void {
  const clipName = selected;
  if (!clipName) return;
  const dur = Math.max(0.05, player.duration(clipName));
  const edit = getClipEdit(clipName);
  const inPct = (edit.inTime / dur) * 100;
  const outPct = (edit.outTime / dur) * 100;

  tlMaskLeft.style.width = `${inPct}%`;
  tlMaskRight.style.width = `${100 - outPct}%`;
  tlActiveBorder.style.left = `${inPct}%`;
  tlActiveBorder.style.width = `${Math.max(0.5, outPct - inPct)}%`;
  handleIn.style.left = `${inPct}%`;
  handleOut.style.left = `${outPct}%`;
  rangeSummary.textContent = `IN ${edit.inTime.toFixed(2)}s — OUT ${edit.outTime.toFixed(2)}s (${edit.keys?.length ? "变速 · " + durationOf(edit).toFixed(2) + "s" : edit.speed + "×"})`;
}

function getBoundSlotForClip(clipName: string): string | null {
  for (const [slot, mapped] of Object.entries(config.slotOverrides)) {
    if (mapped === clipName) return slot;
  }
  const form = manifest.forms.find((f) => f.id === config.formId);
  if (form && !engine.getCustomModelLabel()) {
    for (const [slot, mapped] of Object.entries(form.animations.slots)) {
      if (mapped === clipName && !config.slotOverrides[slot]) return slot;
    }
  }
  return null;
}

function renderFormAndVariantSwitchers(): void {
  formSwitcher.innerHTML = "";
  for (const f of manifest.forms.filter((f) => family(f.id) === family(config.formId))) {
    const btn = document.createElement("button");
    btn.textContent = family(f.id) === "fire" ? (f.id.includes("3Ar") ? "陪伴阿布" : "原生火神") : f.name;
    btn.className = f.id === config.formId && !engine.getCustomModelLabel() ? "active" : "";
    btn.addEventListener("click", async () => {
      await loadForm(f.id, config.variantId);
    });
    formSwitcher.appendChild(btn);
  }

  const curForm = manifest.forms.find((f) => f.id === config.formId) ?? manifest.forms[0];
  variantSwitcher.innerHTML = "";
  variantSwitcher.hidden = curForm.variants.length === 1;
  for (const v of curForm.variants) {
    const btn = document.createElement("button");
    btn.textContent = `${v.name}配色`;
    btn.className = v.id === config.variantId ? "active" : "";
    btn.addEventListener("click", async () => {
      if (busy || engine.getCustomModelLabel()) return;
      busy = true;
      try {
        await engine.applyVariant(v.id);
        config.variantId = v.id;
        void portal.resample({ ...config });
        renderFormAndVariantSwitchers();
        changed();
      } finally {
        busy = false;
      }
    });
    variantSwitcher.appendChild(btn);
  }
}

function renderEyeGrid(): void {
  eyeGrid.innerHTML = "";
  btnEyeAuto.classList.toggle("active", config.eyeExpression < 0);
  for (const cell of EYE_EXPRESSION_LABELS) {
    const btn = document.createElement("button");
    btn.textContent = cell.name;
    btn.className = config.eyeExpression === cell.id ? "active" : "";
    btn.addEventListener("click", () => {
      config.eyeExpression = cell.id;
      engine.setManualEyeExpression(cell.id);
      renderEyeGrid();
      changed();
    });
    eyeGrid.appendChild(btn);
  }
}

const lights = ["keyAzimuth", "keyElevation"] as const;
for (const id of lights)
  input(id).oninput = () => {
    config[id] = Number(input(id).value);
    applyStyleControlsFromConfig();
    changed();
  };
button("lightReset").onclick = () => {
  config.keyAzimuth = 35;
  config.keyElevation = 44;
  config.keyPower = 1.15;
  config.fillLight = 1.38;
  prefs.refresh();
  applyStyleControlsFromConfig();
  changed();
};
function applyStyleControlsFromConfig(): void {
  for (const id of lights) {
    input(id).value = String(config[id]);
    el(id + "Val").textContent = config[id] + "°";
  }
  chkOutline.checked = config.outlineEnabled;
  rngOutlineWidth.value = String(config.outlineWidth);
  valOutlineWidth.textContent = `${config.outlineWidth.toFixed(2)}px`;
  colorOutlineCustom.value = config.outlineColor;
  chkCel.checked = config.celShading;
  rngRim.value = String(config.rimLightIntensity);
  rngFade.value = String(config.crossFadeSec);
  valFade.textContent = `${config.crossFadeSec.toFixed(2)}s`;
  rngPetHeight.value = String(config.petPixelHeight);
  valPetHeight.textContent = `${config.petPixelHeight}px`;

  outlineSwatches.querySelectorAll(".swatch").forEach((s) => {
    s.classList.toggle(
      "active",
      (s as HTMLElement).dataset.color?.toLowerCase() === config.outlineColor.toLowerCase(),
    );
  });

  engine.applyStyle({
    outlineEnabled: config.outlineEnabled,
    outlineWidth: config.outlineWidth,
    outlineColor: config.outlineColor,
    celShading: config.celShading,
    rimLightIntensity: config.rimLightIntensity,
    keyAzimuth: config.keyAzimuth,
    keyElevation: config.keyElevation,
    pitch: config.pitch,
    keyPower: config.keyPower,
    fillLight: config.fillLight,
  });
  engine.setManualEyeExpression(config.eyeExpression);
}

// Theme Dark / Light calibration
themeDark.addEventListener("click", () => {
  document.documentElement.dataset.theme = "dark";
  themeDark.setAttribute("aria-pressed", "true");
  themeLight.setAttribute("aria-pressed", "false");
});
themeLight.addEventListener("click", () => {
  document.documentElement.dataset.theme = "light";
  themeLight.setAttribute("aria-pressed", "true");
  themeDark.setAttribute("aria-pressed", "false");
});

// Render & Outline live controls
chkOutline.addEventListener("change", () => {
  config.outlineEnabled = chkOutline.checked;
  applyStyleControlsFromConfig();
  changed();
});
rngOutlineWidth.addEventListener("input", () => {
  config.outlineWidth = Number(rngOutlineWidth.value);
  applyStyleControlsFromConfig();
  changed();
});
outlineSwatches.addEventListener("click", (ev) => {
  const sw = (ev.target as HTMLElement).closest(".swatch") as HTMLButtonElement | null;
  if (!sw?.dataset.color) return;
  config.outlineColor = sw.dataset.color;
  applyStyleControlsFromConfig();
  changed();
});
colorOutlineCustom.addEventListener("input", () => {
  config.outlineColor = colorOutlineCustom.value;
  applyStyleControlsFromConfig();
  changed();
});
chkCel.addEventListener("change", () => {
  config.celShading = chkCel.checked;
  applyStyleControlsFromConfig();
  changed();
});
rngRim.addEventListener("input", () => {
  config.rimLightIntensity = Number(rngRim.value);
  applyStyleControlsFromConfig();
  changed();
});
btnEyeAuto.addEventListener("click", () => {
  config.eyeExpression = -1;
  engine.setManualEyeExpression(-1);
  renderEyeGrid();
  changed();
});

// Motion & Slot controls
rngFade.addEventListener("input", () => {
  config.crossFadeSec = Number(rngFade.value);
  valFade.textContent = `${config.crossFadeSec.toFixed(2)}s`;
  changed();
});
function applyNumericInOut(): void {
  const clip = selected;
  if (!clip) return;
  const dur = player.duration(clip);
  const edit = getClipEdit(clip);
  edit.inTime = Math.max(0, Math.min(Number(inpInTime.value) || 0, dur - 0.01));
  edit.outTime = Math.max(edit.inTime + 0.01, Math.min(Number(inpOutTime.value) || dur, dur));
  saveClipEdit(clip, edit);
  selectClip(clip);
}
inpInTime.addEventListener("change", applyNumericInOut);
inpOutTime.addEventListener("change", applyNumericInOut);
chkLoop.addEventListener("change", () => {
  const clip = selected;
  if (!clip) return;
  const edit = getClipEdit(clip);
  edit.loop = chkLoop.checked;
  saveClipEdit(clip, edit);
  selectClip(clip);
});
chkReverse.addEventListener("change", () => {
  const clip = selected;
  if (!clip) return;
  const edit = getClipEdit(clip);
  edit.reverse = chkReverse.checked;
  saveClipEdit(clip, edit);
  selectClip(clip);
});
btnResetClip.addEventListener("click", () => {
  const clip = selected;
  if (!clip) return;
  delete edits()[clip];
  const saved = config.slices.find((v) => v.id === clip);
  if (saved) config.clipEdits[clip] = structuredClone(saved.base);
  if (!engine.getCustomModelLabel()) changed();
  selectClip(clip);
});
let renaming = false;
const sliceDialog = el("sliceDialog") as HTMLDialogElement;
function openSlice(rename: boolean) {
  if (!selected || engine.getCustomModelLabel()) return;
  renaming = rename;
  el("sliceHeading").textContent = rename ? "重命名动作" : "另存为动作";
  input("sliceName").value = player.name(selected) + (rename ? "" : " · 选段");
  el("sliceInfo").textContent = rename
    ? "节点引用会跟随名称更新。"
    : "将选区、方向和变速单独保存，原动作恢复到上次同步的剪辑。原始文件保持不变。";
  sliceDialog.showModal();
  input("sliceName").select();
}
button("saveTake").onclick = () => openSlice(false);
button("renameTake").onclick = () => openSlice(true);
button("cancelSlice").onclick = () => sliceDialog.close();
el("sliceForm").onsubmit = (ev) => {
  ev.preventDefault();
  const label = input("sliceName").value.trim();
  const duplicate = [...config.slices, ...config.gifs].some(
    (a) => a.label === label && (!renaming || a.id !== selected),
  );
  if (!label || duplicate || engine.getClipNames().some((n) => player.name(n) === label)) {
    el("sliceInfo").textContent = "请输入不重复的动作名称。";
    return;
  }
  const gif = currentGif(),
    slice = config.slices.find((k) => k.id === selected);
  if (renaming) {
    const a = gif || slice;
    if (a) a.label = label;
    changed();
    selectClip(selected);
  } else {
    const cut = structuredClone(getClipEdit(selected));
    const id = (gif ? "gif:" : "slice:") + crypto.randomUUID();
    if (gif) config.gifs.push({ ...gif, id, label, fileId: gif.fileId || gif.id });
    else config.slices.push({ id, label, clip: player.original(selected), base: structuredClone(cut) });
    const prior = profileFor(applied, family(config.formId))?.clipEdits[selected] || slice?.base;
    if (prior) config.clipEdits[selected] = structuredClone(prior);
    else delete config.clipEdits[selected];
    config.clipEdits[id] = cut;
    clipSearch.value = "";
    changed();
    selectClip(id);
    clipList.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    notify("已加入动作库，可拖入动作情景。");
  }
  sliceDialog.close();
};
button("removeTake").onclick = () => {
  if (currentGif()) {
    el("removeGif").click();
    return;
  }
  const item = config.slices.find((v) => v.id === selected);
  if (!item) return;
  if (
    Object.values(config.scenes).some((s) => s.steps.some((v) => v.source === selected)) ||
    Object.values(config.game.feedback).some((f) => f.reaction === selected)
  ) {
    notify("有情景或捏捏反馈使用此动作，请先替换。");
    return;
  }
  config.slices = config.slices.filter((v) => v !== item);
  delete config.clipEdits[selected];
  delete config.sound.overrides[selected];
  changed();
  selectClip(item.clip);
};
async function loadForm(id: string, variant: string, save = true) {
  if (busy) return;
  busy = true;
  try {
    sounds.stop();
    await engine.loadPackForm(manifest, id, variant);
    const failed = await engine.installMotions(config.modules);
    if (failed.length) notify("模块不可用 · " + failed.join(" / "));
    config.formId = id;
    config.variantId = variant;
    if (save) changed();
    onModelLoaded(form().name);
  } catch (e) {
    notify("角色加载失败 " + String(e));
  } finally {
    busy = false;
  }
  if (panel === "scene") preview(false);
  else if (panel === "physics") beginTrial("walk");
}
function onModelLoaded(label: string) {
  const stats = engine.getMeshStats(),
    custom = !!engine.getCustomModelLabel();
  prefs.refresh();
  drawModules();
  currentModelTag.textContent = config.nickname || label;
  document.documentElement.style.setProperty("--partner", form().accent || "#b598ff");
  refreshTheme();
  if (document.body.dataset.partner !== family(config.formId) || custom) {
    takes = [];
    candidates.replaceChildren();
    el("modulePicker").hidden = true;
  }
  document.body.dataset.partner = family(config.formId);
  telemetryStats.textContent =
    stats.bones + " 骨骼 · " + stats.clips + " 动作 · " + stats.triangles.toLocaleString() + " 三角面";
  engine.setShowSkeleton(showSkeleton);
  applyStyleControlsFromConfig();
  angleControls();
  renderFormAndVariantSwitchers();
  renderEyeGrid();
  importStatusText.textContent = custom ? "仅会话预览 · " + label : "内置角色 · " + label;
  syncPetBtn.disabled = custom;
  dirty();
  clipSearch.value = "";
  selected = engine.getCurrentClipName() || engine.getClipNames()[0] || "";
  if (custom) updateCamera();
  else stageView();
  if (selected) selectClip(selected);
  else {
    player.gif.hide();
    canvasEl.style.opacity = "1";
    vpClipName.textContent = "静态 GLB";
    vpClipMeta.textContent = "没有骨骼动作";
    renderClipList();
    button("saveTake").disabled = true;
    el("gifControls").hidden = true;
  }
}

// Importing animation data is separate from previewing an external model.
const moduleFile = input("moduleFile"),
  candidates = el("availableTakes") as HTMLSelectElement;
let takes: Candidate[] = [],
  origin = "";
button("pickMotion").onclick = () => moduleFile.click();
const moduleNote = (msg: string) => {
  el("moduleHelp").textContent = msg;
};
candidates.onchange = () => {
  input("takeLabel").value = takes[candidates.selectedIndex]?.label || "";
};
function drawModules() {
  const custom = !!engine.getCustomModelLabel();
  button("pickMotion").disabled = custom;
  el("modulePicker").hidden = custom || !takes.length;
  el("installedMotions").replaceChildren(
    ...config.modules.map((m) => {
      const row = document.createElement("div"),
        b = document.createElement("button"),
        del = document.createElement("button");
      b.className = "mini-btn moduleName";
      b.title = m.origin;
      b.disabled = custom || !engine.getClipDuration(m.id);
      b.textContent = m.label + (b.disabled && !custom ? " · 不可用" : "");
      b.onclick = () => selectClip(m.id);
      del.className = "mini-btn";
      del.textContent = "移除";
      del.disabled = custom;
      del.onclick = async () => {
        if (busy) return;
        const used = Object.entries(config.scenes).find(([, s]) => s.steps.some((v) => v.source === m.id));
        if (used)
          return moduleNote("请先替换情景中的动作 · " + (used[1].title || triggers[used[0] as Trigger]));
        if (config.slices.some((t) => t.clip === m.id)) return moduleNote("请先移除引用它的选段");
        if (
          Object.values(config.game.feedback).some((v) => v.reaction === m.id) ||
          Object.values(config.slotOverrides).includes(m.id)
        )
          return moduleNote("请先替换引用它的捏捏反馈或拖动动作");
        if (del.textContent !== "确认移除") {
          del.textContent = "确认移除";
          return;
        }
        if (selected === m.id) selectClip("Idle");
        config.modules = config.modules.filter((n) => n.id !== m.id);
        delete config.clipEdits[m.id];
        delete config.sound.overrides[m.id];
        await engine.installMotions(config.modules);
        changed();
        onModelLoaded(form().name);
        moduleNote("已移出草稿，仍可撤回。原文件保留。");
      };
      row.append(b, del);
      return row;
    }),
  );
}
moduleFile.onchange = async () => {
  const file = moduleFile.files?.[0];
  moduleFile.value = "";
  if (!file || busy || engine.getCustomModelLabel()) return;
  busy = true;
  takes = [];
  el("modulePicker").hidden = true;
  try {
    if (file.size > (/\.glb$/i.test(file.name) ? 48 * 1024 * 1024 : 256 * 1024))
      throw Error("GLB 限 48 MB，JSON 限 256 KB");
    const bones = new Set(engine.getBoneNames());
    takes = /\.glb$/i.test(file.name)
      ? readRotations(await file.arrayBuffer(), bones)
      : readLayers(await file.text(), bones, engine.getClipNames());
    origin = file.name;
    candidates.replaceChildren(
      ...takes.map((t, i) => new Option(t.label + " · " + t.seconds.toFixed(2) + " s", String(i))),
    );
    candidates.selectedIndex = 0;
    input("takeLabel").value = takes[0].label;
    el("modulePicker").hidden = false;
    moduleNote(origin + " · " + takes.length + " 个兼容动作。选择一个并命名，加入后可继续选取。");
  } catch (err) {
    moduleNote("未载入 · " + String(err));
  } finally {
    busy = false;
  }
};
button("addMotion").onclick = async () => {
  const item = takes[candidates.selectedIndex],
    label = input("takeLabel").value.trim();
  if (busy || !item || engine.getCustomModelLabel()) return;
  if (
    !label ||
    engine.getClipNames().some((n) => player.name(n) === label) ||
    [...config.slices, ...config.gifs, ...config.modules].some((n) => n.label === label)
  )
    return moduleNote("请给动作起一个未使用的名字");
  busy = true;
  try {
    const ref = await saveMotion(item, label, origin);
    const refs = [...config.modules, ref];
    const errors = await engine.installMotions(refs);
    if (!engine.getClipDuration(ref.id)) throw Error(errors.join(" / "));
    try {
      saveDraft({ ...config, modules: refs });
    } catch (err) {
      await engine.installMotions(config.modules);
      throw err;
    }
    config.modules = refs;
    history6.record(config);
    dirty();
    onModelLoaded(form().name);
    selectClip(ref.id);
    moduleNote("已加入「" + label + "」。可在动作剪辑中裁切，或拖进动作情景，最后同步。");
  } catch (err) {
    moduleNote("未加入 · " + String(err));
  } finally {
    busy = false;
  }
};
async function importFiles(files: File[]) {
  if (!files.length || busy) return;
  selectPanel("model");
  if (files.length === 1 && /\.glb$/i.test(files[0].name)) {
    busy = true;
    try {
      const file = files[0];
      const buf = await file.arrayBuffer();
      const u = new DataView(buf);
      if (u.getUint32(0, true) !== 0x46546c67 || u.getUint32(4, true) !== 2)
        throw Error("请选择 GLB 2.0 模型");
      const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, u.getUint32(12, true))));
      if (
        [...(doc.buffers ?? []), ...(doc.images ?? [])].some((item) => item.uri && !/^data:/i.test(item.uri))
      )
        throw Error("只接受资源内嵌的 GLB");
      await engine.loadCustomGlb(buf, file.name);
      customEdits = {};
      onModelLoaded(file.name);
    } catch (e) {
      notify("GLB 导入失败 " + String(e));
    } finally {
      busy = false;
    }
    return;
  }
  if (engine.getCustomModelLabel()) await loadForm(config.formId, config.variantId, false);
  busy = true;
  const status = el("gifStatus");
  const errors: string[] = [];
  let first = "",
    count = 0;
  for (const file of files) {
    status.textContent = "正在逐帧检查 " + file.name;
    try {
      if (!/\.gif$/i.test(file.name)) throw Error("请选择 GIF，或单独导入一个 GLB");
      const asset = await importGif(file);
      const same = config.gifs.filter(
        (g) => g.label === asset.label || g.label.startsWith(asset.label + " · "),
      ).length;
      if (same) asset.label += " · " + (same + 1);
      config.gifs.push(asset);
      changed();
      first ||= asset.id;
      count++;
    } catch (e) {
      errors.push(file.name + " " + String(e));
    }
  }
  busy = false;
  if (first) {
    clipSearch.value = "";
    selectClip(first);
    clipList.scrollTop = 0;
  }
  status.textContent =
    "已载入 " +
    count +
    " 条。" +
    (errors.length ? errors.join(" ") : "选中素材后可剪帧，复制剪辑可分成入睡和熟睡两段。");
  if (errors.length) notify(errors[0]);
}
const gifInput = input("gifInput");
el("pickGif").onclick = () => gifInput.click();
btnPickGlb.onclick = () => glbFileInput.click();
for (const picker of [gifInput, glbFileInput])
  picker.onchange = () => {
    void importFiles(Array.from(picker.files ?? []));
    picker.value = "";
  };
btnRestoreWolf.onclick = () => void loadForm(config.formId, config.variantId, false);
viewportShell.ondragover = (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  dropOverlay.hidden = false;
};
viewportShell.ondragleave = (e) => {
  if (!viewportShell.contains(e.relatedTarget as Node)) dropOverlay.hidden = true;
};
viewportShell.ondrop = (e) => {
  e.preventDefault();
  dropOverlay.hidden = true;
  void importFiles(Array.from(e.dataTransfer?.files ?? []));
};
for (const id of ["firstFrame", "lastFrame", "gifDir", "gifScale"])
  el(id).onchange = () => {
    const g = currentGif();
    if (!g) return;
    const edit = getClipEdit(g.id);
    const a = clamp(Math.round(+input("firstFrame").value), 0, g.starts.length - 1);
    const b = clamp(Math.round(+input("lastFrame").value), a, g.starts.length - 1);
    edit.inTime = g.starts[a];
    edit.outTime = g.starts[b + 1] ?? g.duration;
    g.facing = +input("gifDir").value === 1 ? 1 : -1;
    g.scale = clamp(+input("gifScale").value || 1, 0.2, 1.3);
    saveClipEdit(g.id, edit);
    selectClip(g.id);
  };
el("editGif").onclick = () => selectPanel("motion");
el("copyGif").onclick = () => {
  const g = currentGif();
  if (!g) return;
  const copy = {
    ...g,
    id: "gif:" + crypto.randomUUID(),
    fileId: g.fileId || g.id,
    label: g.label.split(" · 剪辑")[0] + " · 剪辑 " + (config.gifs.length + 1),
  };
  config.gifs.push(copy);
  saveClipEdit(copy.id, getClipEdit(g.id));
  selectClip(copy.id);
  clipList.querySelector(".active")?.scrollIntoView({ block: "nearest" });
};
el("removeGif").onclick = () => {
  const g = currentGif();
  if (!g) return;
  const refs = [
    ...Object.entries(config.slotOverrides)
      .filter(([, id]) => id === g.id)
      .map(([k]) => STANDARD_SLOT_LABELS[k] || k),
    ...Object.entries(config.scenes)
      .filter(([, s]) => s.steps.some((step) => step.source === g.id))
      .map(([k]) => triggers[k as Trigger] || config.scenes[k].title),
  ];
  if (refs.length) {
    notify("请先解除引用 · " + refs.join("、"));
    return;
  }
  config.gifs = config.gifs.filter((a) => a !== g);
  delete config.clipEdits[g.id];
  delete config.sound.overrides[g.id];
  changed();
  selectClip("Idle");
};
rngPetHeight.oninput = () => {
  config.petPixelHeight = Number(rngPetHeight.value);
  valPetHeight.textContent = config.petPixelHeight + "px";
  changed();
};

function togglePlay() {
  if (!player.cue || !selected) return;
  if (ending) {
    if (panel === "scene") {
      if (!singlePreview) {
        preview(false);
        return;
      }
      const { list, path, library } = singlePreview;
      editor.sounding = false;
      editor.path = path.slice();
      sceneStart = library ? -1 : 0;
      displacement = 0;
      player.heading.dir = -1;
      if (btnResetCam.getAttribute("aria-pressed") === "true") stageView(list);
      player.play(structuredClone(list));
    } else selectClip(selected);
    return;
  }
  player.setPaused(!player.paused);
  setTransport();
}
btnPlayPause.onclick = togglePlay;
function seek(t: number) {
  if (!player.cue) return;
  ending = false;
  player.setPaused(true);
  setTransport();
  player.seek(t);
  sounds.begin();
}
btnJumpIn.onclick = () => {
  if (player.cue) seek(player.cue.edit.inTime);
};
btnJumpOut.onclick = () => {
  if (player.cue) seek(player.cue.edit.outTime);
};
function stepTime(dir: number) {
  if (!player.cue) return;
  const cue = player.cue;
  const asset = config.gifs.find((g) => g.id === cue.clip);
  const t = player.time;
  const next = asset
    ? asset.starts[
        clamp(
          frameIndex(asset.starts, Math.min(t, cue.edit.outTime - 0.00001)) + dir,
          0,
          asset.starts.length - 1,
        )
      ]
    : t + dir / 30;
  seek(clamp(next, 0, player.duration(cue.clip)));
}
btnStepPrev.onclick = () => stepTime(-1);
btnStepNext.onclick = () => stepTime(1);

// Viewport toggles & Orbit / Pinch interaction
btnGrid.addEventListener("click", () => {
  const next = !viewportShell.classList.contains("checker-grid");
  viewportShell.classList.toggle("checker-grid", next);
  btnGrid.setAttribute("aria-pressed", String(next));
});
btnSkeleton.addEventListener("click", () => {
  showSkeleton = !showSkeleton;
  engine.setShowSkeleton(showSkeleton);
  btnSkeleton.setAttribute("aria-pressed", String(showSkeleton));
});
btnResetCam.onclick = () => {
  stageView(panel === "scene" ? [...editor.nodes, player.cue].filter(Boolean) : [player.cue].filter(Boolean));
};

canvasEl.addEventListener("contextmenu", (e) => e.preventDefault());
canvasEl.addEventListener("pointerdown", (ev) => {
  if (player.gif.active || busy) return;
  if (panel === "game" && ev.button === 0) {
    pinchActive = prefs.grab(ev.clientX, ev.clientY);
    if (pinchActive) {
      pinchStartX = ev.clientX;
      pinchStartY = ev.clientY;
      canvasEl.setPointerCapture(ev.pointerId);
      setTransport();
    }
    return;
  }
  if (engine.pinch.active) return;
  if (btnResetCam.getAttribute("aria-pressed") === "true") {
    camYaw = (-player.heading.yaw * Math.PI) / 180;
    camPitch = (config.pitch * Math.PI) / 180;
    camDist = 2.95;
  }
  canvasEl.setPointerCapture(ev.pointerId);
  lastPointerX = ev.clientX;
  lastPointerY = ev.clientY;
  orbitDragging = true;
});
canvasEl.addEventListener("pointermove", (ev) => {
  if (pinchActive) {
    engine.pinch.move(ev.clientX - pinchStartX, ev.clientY - pinchStartY);
    return;
  }
  if (!orbitDragging) return;
  camYaw -= (ev.clientX - lastPointerX) * 0.0085;
  camPitch += (ev.clientY - lastPointerY) * 0.0065;
  lastPointerX = ev.clientX;
  lastPointerY = ev.clientY;
  updateCamera();
});
function endDrag() {
  orbitDragging = false;
  if (pinchActive) {
    pinchActive = false;
    prefs.end();
  }
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
  canvasEl.addEventListener(type, endDrag);
window.addEventListener("blur", endDrag);
canvasEl.addEventListener(
  "wheel",
  (ev) => {
    ev.preventDefault();
    if (player.gif.active || engine.pinch.active) return;
    if (btnResetCam.getAttribute("aria-pressed") === "true") camYaw = (-player.heading.yaw * Math.PI) / 180;
    camDist = Math.max(1.25, Math.min(4.8, camDist + ev.deltaY * 0.0018));
    updateCamera();
  },
  { passive: false },
);

let trackDragMode: "scrub" | "in" | "out" | null = null;
function applyTimelinePointer(clientX: number): void {
  const clip = selected;
  if (!clip) return;
  const dur = Math.max(0.05, player.duration(clip));
  const rect = timelineTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const sec = ratio * dur;

  if (trackDragMode === "scrub") {
    seek(sec);
  } else if (trackDragMode === "in") {
    const edit = getClipEdit(clip);
    edit.inTime = Math.max(0, Math.min(sec, edit.outTime - 0.01));
    saveClipEdit(clip, edit);
    inpInTime.value = edit.inTime.toFixed(2);
    updateTrimVisuals();
    seek(edit.inTime);
  } else if (trackDragMode === "out") {
    const edit = getClipEdit(clip);
    edit.outTime = Math.max(sec, edit.inTime + 0.01);
    saveClipEdit(clip, edit);
    inpOutTime.value = edit.outTime.toFixed(2);
    updateTrimVisuals();
    seek(edit.outTime);
  }
}

handleIn.addEventListener("pointerdown", (ev) => {
  ev.stopPropagation();
  trackDragMode = "in";
  timelineTrack.setPointerCapture(ev.pointerId);
});
handleOut.addEventListener("pointerdown", (ev) => {
  ev.stopPropagation();
  trackDragMode = "out";
  timelineTrack.setPointerCapture(ev.pointerId);
});
timelineTrack.addEventListener("pointerdown", (ev) => {
  if (ev.target === handleIn || ev.target === handleOut) return;
  trackDragMode = "scrub";
  timelineTrack.setPointerCapture(ev.pointerId);
  applyTimelinePointer(ev.clientX);
});
timelineTrack.addEventListener("pointermove", (ev) => {
  if (trackDragMode) applyTimelinePointer(ev.clientX);
});
timelineTrack.addEventListener("pointerup", (ev) => {
  if (trackDragMode) {
    if (trackDragMode !== "scrub") {
      const clip = selected;
      if (clip) selectClip(clip);
    }
    trackDragMode = null;
    try {
      timelineTrack.releasePointerCapture(ev.pointerId);
    } catch {
      // ignore
    }
  }
});

clipSearch.addEventListener("input", () => {
  clipList.scrollTop = 0;
  renderClipList();
});

syncPetBtn.onclick = async () => {
  if (busy || engine.getCustomModelLabel()) return;
  try {
    const error = editor.validate() || archivedIssue(config, manifest.forms);
    if (error) {
      notify("未同步 · " + error);
      return;
    }
    await broadcastConfig(config);
    applied = structuredClone(config);
    clearDraft();
    dirty();
    syncToast.hidden = false;
    window.setTimeout(() => (syncToast.hidden = true), 2500);
    notify("已同步 · 在首页卡片边缘启动或收起伙伴");
  } catch (e) {
    notify("同步未完成 " + String(e));
  }
};
button("discard").onclick = async () => {
  if (busy) return;
  clearDraft();
  editor.hide();
  prefs.clear();
  config = promote(populate(loadSavedConfig(), manifest.forms), family(config.formId));
  history6.reset(config);
  editor.restore();
  applied = structuredClone(config);
  await loadForm(config.formId, config.variantId, false);
  selectPanel(panel);
  notify("已恢复桌面正在使用的设置");
};
async function restoreEdit(forward: boolean) {
  if (busy || engine.getCustomModelLabel()) return;
  const next = history6.step(forward);
  if (!next) return notify(forward ? "没有可重做的操作" : "没有可撤销的编辑");
  const reload =
    next.formId !== config.formId ||
    next.variantId !== config.variantId ||
    JSON.stringify(next.modules) !== JSON.stringify(config.modules);
  const keep = selected;
  prefs.clear();
  config = next;
  editor.restore();
  history6.adopt(config);
  changed();
  if (reload) await loadForm(config.formId, config.variantId, false);
  else {
    applyStyleControlsFromConfig();
    renderEyeGrid();
    renderFormAndVariantSwitchers();
    angleControls();
    drawModules();
  }
  selected = player.duration(keep) ? keep : "Idle";
  sceneStart = -1;
  selectPanel(panel);
  notify(forward ? "已重做" : "已撤销");
}
installCommands({
  undo: () => void restoreEdit(false),
  redo: () => void restoreEdit(true),
  group: () => editor.group(),
  remove: () => editor.deleteSelected(),
  play: togglePlay,
  scene: () => button("previewScene").click(),
  fit: () => button("zoomFit").click(),
  large: () => button("expandGraph").click(),
  save: () => syncPetBtn.click(),
  mute: () => {
    config.sound.enabled = !config.sound.enabled;
    changed();
    notify(config.sound.enabled ? "已启用动作声音" : "动作声音已静音");
  },
});
const split = installSplitters(() => family(config.formId), resizeViewport);
window.addEventListener("resize", resizeViewport);

let lastTs = performance.now();
let jumpStart = 0,
  jumpDelta = 0,
  lastPhase = 1,
  lastJump: Cue | undefined;

function loop(now: number) {
  if (document.body.dataset.surface === "home" || document.hidden || document.body.dataset.suspended) {
    lastTs = now;
    window.setTimeout(() => requestAnimationFrame(loop), 150);
    return;
  }
  if (sleeping) {
    field.tick(now);
    lastTs = now;
    requestAnimationFrame(loop);
    return;
  }
  if (
    !busy &&
    portal?.data.idle > 0 &&
    !held &&
    !orbitDragging &&
    !pinchActive &&
    !document.querySelector("dialog[open]") &&
    !engine.getCustomModelLabel() &&
    !player.loading &&
    now - activity >= portal.data.idle * 1000
  ) {
    openSpace();
    requestAnimationFrame(loop);
    return;
  }
  const dt = clamp((now - lastTs) / 1000, 0, 0.05);
  lastTs = now;
  if (!busy) {
    const stage = btnResetCam.getAttribute("aria-pressed") === "true";
    const scene = panel === "scene" && sceneStart >= 0;
    const walking = panel === "physics" && (trial === "walk" || trial === "run");
    if (panel === "physics") {
      const p = config.physics;
      if (trial === "fall" && !player.waiting) {
        fallSpeed += p.gravity * dt;
        trialY -= fallSpeed * dt;
        if (trialY <= 0) {
          trialY = 0;
          trial = "";
          const level = dropTier(dropHeight, config.behavior.drop);
          selectClip(level === "impact" ? "Stun" : level === "land" ? "Landing" : "Idle");
          player.cue.edit.loop = false;
          player.cue.seconds = durationOf(player.cue.edit);
          player.play([player.cue]);
          el("physicsStatus").textContent =
            "落地速度 " + Math.round(fallSpeed) + " px/s · " + player.cue.clip;
        }
      }
      engine.getPivot().position.y = trialY / scale;
      if (walking)
        el("physicsStatus").textContent =
          "桌面基准 " + (trial === "walk" ? p.walk : p.run) + " px/s · 动作变速会同步改变位移";
      if (trial === "fall") el("physicsStatus").textContent = "下落速度 " + Math.round(fallSpeed) + " px/s";
    }
    if (stage && (scene || walking)) {
      const dx = player.distance(dt, (scale * 260) / config.petPixelHeight);
      const limit = Math.max(
        0.025 * scale,
        viewportShell.clientWidth * 0.5 -
          0.87 * scale -
          15 -
          (config.physics.margin * scale) / config.petPixelHeight,
      );
      displacement = clamp(displacement + dx, -limit, limit);
      if (dx < 0 && displacement <= -limit) player.heading.dir = 1;
      if (dx > 0 && displacement >= limit) player.heading.dir = -1;
    }
    const frameDelta = player.advance(dt);
    if (cursorPreview && scene) displacement = cursorPreview.origin + cursorPreview.dx * player.progress;
    const jump = player.jumping;
    const phase = player.jumpProgress;
    if (
      jump &&
      (!lastJump ||
        (lastJump !== player.cue && !player.continuingJump) ||
        (phase < lastPhase && !player.paused))
    ) {
      jumpStart = scene && stage ? displacement / scale : 0;
      const limit = Math.max(0, (viewportShell.clientWidth * 0.5) / scale - 1.02);
      const wanted = config.physics.jumpTravel / config.petPixelHeight;
      if (
        Math.abs(jumpStart + player.heading.dir * wanted) > limit &&
        Math.sign(jumpStart) === player.heading.dir
      )
        player.heading.dir = player.heading.dir === 1 ? -1 : 1;
      jumpDelta = clamp(jumpStart + player.heading.dir * wanted, -limit, limit) - jumpStart;
    }
    lastJump = jump ? player.cue : undefined;
    lastPhase = phase;
    const previewTravel = jump ? jumpDelta * phase : 0;
    if (jump && stage && scene) displacement = (jumpStart + previewTravel) * scale;
    const offset = stage && (scene || walking) ? displacement : 0;
    if (jump || trial !== "fall") engine.stageJump(jump ? player.jumpLift / config.petPixelHeight : 0);
    if (jump && panel === "physics")
      el("physicsStatus").textContent =
        "跳高 " +
        Math.round(player.jumpLift) +
        " px · 横移 " +
        Math.round(Math.abs(previewTravel * config.petPixelHeight)) +
        " px";
    viewportShell.dataset.lift = String(Math.round(player.jumpLift));
    viewportShell.dataset.travel = String(Math.round(previewTravel * config.petPixelHeight));
    player.draw(dt, frameDelta, stage, jump ? jumpStart + previewTravel : offset / scale);
    const waiting = !!player.cue?.block && scene && !ending;
    el("passWait").hidden = el("failWait").hidden = !waiting;
    if (waiting && !player.waiting && player.elapsed >= player.cue.wait!.seconds)
      player.resolve(player.cue.wait!.kind === "delay", form(), editor.gates);
    sounds.tick();
    const cue = player.cue;
    if (cue && selected) {
      if (player.gif.active)
        player.gif.layout(
          scale,
          Math.min(scale * 1.65, viewportShell.clientWidth - 28),
          floor,
          player.heading.dir,
          offset,
        );
      if (stage)
        telemetryCoords.textContent =
          "桌面镜头 · " + Math.round(player.heading.yaw) + "° / " + config.pitch + "°";
      if (cue.edit.keys?.length)
        vpClipMeta.textContent = rateAt(player.time, cue.edit).toFixed(2) + "× · 变速";
      if (scene) editor.mark(player.index, player.progress);
      const dur = player.duration(cue.clip),
        t = player.time;
      tlPlayhead.style.left = clamp((t / Math.max(0.001, dur)) * 100, 0, 100) + "%";
      timecodeText.textContent = scene
        ? player.elapsed.toFixed(2) + "s / " + (cue.wait?.seconds ?? cue.seconds).toFixed(2) + "s"
        : t.toFixed(2) + "s / " + dur.toFixed(2) + "s";
      const lines = cue.line
        .split("//")
        .map((s) => s.trim())
        .filter(Boolean);
      const line = lines[Math.floor((player.elapsed * 1000) / manifest.dialogue.bubbleMs)];
      el("previewLine").hidden = !line || !scene;
      if (line) el("previewLine").textContent = line;
      if (panel === "game") prefs.tick(now);
      el("previewHint").textContent =
        panel === "game"
          ? "左键捏捏 · 右键旋转 · 滚轮缩放"
          : player.gif.active
            ? "GIF · 使用原始帧间隔"
            : stage
              ? "拖动环绕 · 滚轮缩放"
              : "自由视角 · 点「桌面镜头」复位";
    }
  }
  requestAnimationFrame(loop);
}

let portal: Portal;
let activity = performance.now(),
  held = false;
let sleeping: { panel: string; selected: string; time: number; paused: boolean } | undefined;
function openSpace() {
  if (sleeping || busy || !player.cue || engine.getCustomModelLabel()) return;
  sleeping = { panel, selected, time: player.time, paused: player.paused };
  hushPreview();
  field.enter(portal.data.motion);
}
const field = new Field(player, getClipEdit, (clip) => {
  const old = sleeping!;
  sleeping = undefined;
  document.body.dataset.surface = "studio";
  activity = performance.now();
  engine.setShadowVisible(true);
  selected = old.selected;
  selectPanel(clip ? "motion" : old.panel);
  if (clip) {
    selectClip(clip);
    clipList.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  } else if (old.panel === "motion" && old.selected === selected) {
    seek(old.time);
    player.setPaused(old.paused);
  }
});
for (const ev of [
  "pointermove",
  "pointerdown",
  "pointerup",
  "pointercancel",
  "keydown",
  "wheel",
  "input",
  "focus",
  "blur",
  "visibilitychange",
])
  window.addEventListener(
    ev,
    () => {
      if (ev === "pointerdown") held = true;
      if (["pointerup", "pointercancel", "blur"].includes(ev)) held = false;
      activity = performance.now();
    },
    true,
  );
function refreshTheme() {
  if (!portal) return;
  const p = palette(portal.data, family(config.formId));
  theme(p);
  button("partnersOpen").textContent = "‹ " + (p.name || config.nickname || form().name);
  button("partnersOpen").title = "返回伙伴首页";
}
function leaveEditor() {
  if (busy || !portal) return;
  if (engine.getCustomModelLabel()) return notify("请先在导入页恢复内置模型");
  prefs.clear();
  editor.hide();
  sounds.stop();
  player.setPaused(true);
  player.gif.hide();
  engine.releaseModel();
  engine.resize(1, 1);
  portal.show(el("lobby").hidden);
}
button("partnersOpen").onclick = leaveEditor;
button("spaceHome").onclick = async () => {
  await portal.reverse();
  field.exit();
  leaveEditor();
};
button("toField").onclick = openSpace;
viewportShell.addEventListener("dblclick", (e) => {
  if (
    panel !== "game" &&
    !(e.target as Element).closest("button,.vp-transport,input,select") &&
    !engine.hitTestClientPoint(e.clientX, e.clientY)
  )
    openSpace();
});
window.addEventListener("keydown", (e) => {
  if (
    e.defaultPrevented ||
    document.body.dataset.surface !== "studio" ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.shiftKey ||
    document.querySelector("dialog[open]") ||
    (e.target as Element)?.closest?.("input,textarea,select,[contenteditable=true]")
  )
    return;
  if (e.key === "Escape" && !e.repeat) {
    if (!el("comboInspector").hidden) {
      editor.hide();
      return;
    }
    openSpace();
  }
  if (panel !== "motion") return;
  if (e.key === "ArrowLeft") button("btnStepPrev").click();
  if (e.key === "ArrowRight") button("btnStepNext").click();
  if (e.code === "KeyI" || e.code === "KeyO") {
    const t = e.code === "KeyI" ? inpInTime : inpOutTime;
    t.value = player.time.toFixed(3);
    applyNumericInOut();
  }
});
button("desktopShow").onclick = () => {
  const key = family(config.formId);
  if (!actors(applied).includes(key)) return notify("请先在首页启动这位伙伴");
  if (hasDraft()) return notify("请先同步到桌宠，再演示当前情景");
  localStorage.setItem("apet.demo", JSON.stringify({ key, scene: editor.id, at: Date.now() }));
};
async function enterEditor(key: string) {
  if (busy || !profileFor(config, key)) return;
  if (sleeping) field.exit();
  if (document.body.dataset.surface === "studio" && family(config.formId) === key) return;
  if (engine.getCustomModelLabel()) return notify("请先恢复内置模型");
  prefs.clear();
  editor.hide();
  sounds.stop();
  const switching = key !== family(config.formId);
  config = promote(config, key);
  if (switching) {
    editor.id = "manual";
    editor.index = 0;
    focusClip = "";
    singlePreview = undefined;
    clipList.scrollTop = 0;
    clipSearch.value = "";
    selected = "";
    sceneStart = -1;
    showSkeleton = false;
    btnSkeleton.setAttribute("aria-pressed", "false");
    if (hasDraft()) saveDraft(config);
  }
  history6.reset(config);
  editor.restore();
  document.body.dataset.surface = "studio";
  if (!el("lobby").classList.contains("diving")) el("lobby").hidden = true;
  refreshTheme();
  resizeViewport();
  await loadForm(config.formId, config.variantId, false);
  if (!engine.getClipNames().length) throw Error("模型未能加载");
  refreshTheme();
  selectPanel("scene");
  activity = performance.now();
  editor.switchTo(editor.id);
}
async function toggleActor(key: string) {
  // Apply only the live roster here. Edits stay in the draft until explicit sync.
  const live = populate(loadSavedConfig(), manifest.forms);
  const next = actors(live).includes(key) ? actors(live).filter((k) => k !== key) : [...actors(live), key];
  live.roster.running = next;
  config.roster.running = [...next];
  applied = structuredClone(live);
  if (hasDraft()) saveDraft(config);
  await broadcastConfig(live);
  portal.message(
    (profileFor(live, key).nickname ||
      manifest.forms.find((f) => f.id === profileFor(live, key).formId)?.name) +
      (next.includes(key) ? " 已从屏幕左侧入场" : " 已收起"),
  );
}
async function boot() {
  manifest = await fetchManifest(config.packId);
  populate(config, manifest.forms);
  populate(applied, manifest.forms);
  // Preserve the draft's imported roster. Live launch changes update both.
  installProject(
    () => config,
    engine,
    () => manifest.forms.map((f) => f.id),
    () => editor.validate() || archivedIssue(config, manifest.forms),
  );
  portal = new Portal(
    manifest.forms,
    () => config,
    enterEditor,
    toggleActor,
    () => {
      config = swapFire(config);
      saveDraft(config);
      dirty();
    },
    openSpace,
  );
  history6.reset(config);
  for (const id of ["dark", "light"] as const)
    button(id === "dark" ? "themeDark" : "themeLight").addEventListener("click", () => {
      portal.data.autoTheme = false;
      palette(portal.data, family(config.formId)).theme = id;
      refreshTheme();
      portal.persist();
      refreshTheme();
    });
  window.addEventListener("storage", (evt) => {
    if (evt.key === "apet.focus" && evt.newValue) {
      const dest = JSON.parse(evt.newValue);
      if (!document.querySelector("dialog[open]") && profileFor(config, dest.key))
        void portal.enter(dest.key);
    }
  });
  await listenConfigSync(async (next) => {
    populate(next, manifest.forms);
    if (JSON.stringify(next) === JSON.stringify(applied)) return;
    const previous = config.formId,
      v = config.variantId;
    mergeQuickChanges(config, applied, next);
    applied = structuredClone(next);
    config.roster.running = [...actors(next)];
    if (hasDraft()) saveDraft(config);
    if (!el("lobby").hidden) {
      portal.render();
      return;
    }
    if (!engine.getCustomModelLabel() && (previous !== config.formId || v !== config.variantId)) {
      if (sleeping) field.exit();
      await loadForm(config.formId, config.variantId, false);
    } else {
      applyStyleControlsFromConfig();
      angleControls();
      renderEyeGrid();
    }
  });
  if (sessionStorage.getItem("apet.open") === "editor") {
    sessionStorage.removeItem("apet.open");
    await portal.enter(family(config.formId));
  }
  requestAnimationFrame(loop);
}
boot().catch((e) => {
  console.error(e);
  el("homeNote").textContent = "无法载入伙伴 " + String(e);
});
