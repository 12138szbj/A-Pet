import { textFor } from "../shared/lines";
import { clamp } from "../shared/actions";
import {
  regions,
  areasFor,
  defaultPhysics,
  defaultPinch,
  EYE_EXPRESSION_LABELS,
  type Region,
  type PetRuntimeConfig,
  type Physics,
} from "../shared/types";
import { updatePinch } from "../shared/rules";
import type { Player } from "../shared/player";
const el = (id: string) => document.getElementById(id)!;
const field = (id: string) => el(id) as HTMLInputElement;
const select = (id: string) => el(id) as HTMLSelectElement;
type Trial = "walk" | "run" | "jump" | "fall";
const specs: [keyof Physics, string, number, number, number, string][] = [
  ["walk", "步行", 10, 650, 1, "px/s"],
  ["run", "奔跑", 30, 1500, 1, "px/s"],
  ["jumpHeight", "跳跃高度", 20, 900, 5, "px"],
  ["jumpTravel", "跳跃距离", 0, 1500, 5, "px"],
  ["gravity", "重力", 150, 5000, 10, "px/s²"],
  ["throwGain", "抛掷力度", 0, 150, 1, "%"],
  ["throwLimit", "初速上限", 100, 2400, 10, "px/s"],
  ["bounce", "撞墙反弹", 0, 100, 1, "%"],
  ["snap", "贴地距离", 0, 60, 1, "px"],

  ["margin", "水平安全边距", 0, 240, 1, "px"],
  ["entry", "入场", 45, 800, 1, "px/s"],
  ["exit", "退场", 100, 1600, 1, "px/s"],
  ["goal", "入场落点", 0, 100, 1, "%"],
  ["idleMin", "待机最短", 1, 120, 1, "秒"],
  ["idleMax", "待机最长", 1, 180, 1, "秒"],
];
export class Preferences {
  region: Region = "head";
  private sync: (() => void)[] = [];
  private demoEye?: number;
  private until = 0;
  private lastLine = "";
  private nextReaction = "";
  private resume = false;
  constructor(
    readonly config: () => PetRuntimeConfig,
    readonly changed: () => void,
    readonly player: Player,
    readonly clip: (name: string) => void,
    readonly apply: () => void,
    readonly trial: (kind: Trial) => void,
    readonly notify: (msg: string) => void,
  ) {
    const range = (
      parent: string,
      id: string,
      label: string,
      min: number,
      max: number,
      step: number,
      unit: string,
      read: () => number,
      set: (v: number) => void,
    ) => {
      const row = document.createElement("label");
      row.className = "rangeField";
      const slider = document.createElement("input"),
        box = document.createElement("input"),
        tail = document.createElement("small");
      slider.type = "range";
      box.type = "number";
      box.id = id + "Box";
      slider.id = id;
      for (const f of [slider, box]) {
        f.min = String(min);
        f.max = String(max);
        f.step = String(step);
        f.ariaLabel = label;
      }
      const reflect = () => {
        slider.value = box.value = String(+read().toFixed(3));
      };
      this.sync.push(reflect);
      const change = (f: HTMLInputElement) => {
        const v = clamp(Number.isFinite(f.valueAsNumber) ? f.valueAsNumber : read(), min, max);
        set(+v.toFixed(3));
        reflect();
        changed();
      };
      slider.oninput = () => change(slider);
      box.onchange = () => change(box);
      tail.textContent = unit;
      row.append(label, slider, box, tail);
      el(parent).append(row);
    };
    for (const [key, label, min, max, step, unit] of specs) {
      range(
        "physicsRanges",
        "phys-" + key,
        label,
        min,
        max,
        step,
        unit,
        () => config().physics[key],
        (v) => {
          const p = config().physics;
          p[key] = v;
          if (key === "idleMin" && v > p.idleMax) p.idleMax = v;
          if (key === "idleMax" && v < p.idleMin) p.idleMin = v;
          if (key === "idleMax" || key === "idleMin") this.sync.forEach((fn) => fn());
        },
      );
    }
    for (const [key, label, min, max, step, unit] of [
      ["pitch", "俯仰角", -12, 38, 1, "°"],
      ["keyPower", "主光强度", 0, 3, 0.05, "×"],
      ["fillLight", "环境补光", 0, 3, 0.05, "×"],
    ] as const) {
      range(
        "extraCamera",
        "look-" + key,
        label,
        min,
        max,
        step,
        unit,
        () => config()[key],
        (v) => {
          config()[key] = v;
          apply();
        },
      );
    }
    for (const [key, label, min, max, step, unit] of [
      ["radius", "作用半径", 8, 42, 1, "%"],
      ["stretch", "最大拉伸", 3, 42, 1, "%"],
      ["bounce", "回弹时长", 150, 1200, 10, "ms"],
      ["follow", "周围跟随", 0, 80, 1, "%"],
      ["squeeze", "横向收拢", 0, 90, 1, "%"],
    ] as const) {
      range(
        "gameRanges",
        "play-" + key,
        label,
        min,
        max,
        step,
        unit,
        () => config().game[key],
        (v) => (config().game[key] = v),
      );
    }
    for (const [key, title] of Object.entries(regions)) {
      const b = document.createElement("button");
      b.textContent = title;
      b.dataset.part = key;
      b.onclick = () => {
        this.region = key as Region;
        this.renderPart();
      };
      el("parts").append(b);
    }
    for (const e of EYE_EXPRESSION_LABELS) select("partEye").add(new Option(e.name, String(e.id)));
    const edit = (event: Event) => {
      const f = this.feedback;
      f.line = field("partLine").value;
      f.eye = +select("partEye").value;
      f.reaction = select("partAction").value;
      if (event.target !== select("partEye"))
        updatePinch(config(), this.region, event.target === field("partLine") ? "line" : "reaction");
      changed();
    };
    for (const key of ["partAction", "partEye"]) el(key).onchange = edit;
    field("partLine").oninput = edit;
    el("resetPart").onclick = () => {
      config().game.feedback[this.region] = {
        ...structuredClone(defaultPinch.feedback[this.region]),
        line: textFor(config(), this.region),
      };
      updatePinch(config(), this.region, "both");
      this.renderPart();
      changed();
    };
    el("resetPhysics").onclick = () => {
      config().physics = structuredClone(defaultPhysics);
      this.refresh();
      changed();
    };
    el("tryFeedback").onclick = () => {
      const f = this.feedback;
      this.demoEye = f.eye;
      this.until = performance.now() + 1550;
      this.lastLine = f.line;
      if (f.reaction) this.clip(f.reaction);
    };
    el("trialBtns")
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((b) => (b.onclick = () => trial(b.dataset.test as Trial)));
  }
  get feedback() {
    return this.config().game.feedback[this.region];
  }
  refresh() {
    this.sync.forEach((fn) => fn());
    this.renderPart();
    el("sizeHint").textContent = "桌面按工作区自动限高，预览保持完整取景。";
  }
  private renderPart() {
    const titles = areasFor(this.config().formId);
    if (!titles[this.region]) this.region = "head";
    const f = this.feedback;
    el("parts")
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((b) => {
        const title = titles[b.dataset.part as Region];
        b.hidden = !title;
        if (title) b.textContent = title;
        b.classList.toggle("active", b.dataset.part === this.region);
      });
    const actions = select("partAction");
    actions.replaceChildren(new Option("回到待机", ""));
    for (const item of this.config().slices) actions.add(new Option(item.label, item.id));
    for (const k of this.player.engine.getClipNames()) actions.add(new Option(this.player.name(k), k));
    field("partLine").value = f.line;

    select("partEye").value = String(f.eye);
    actions.value = f.reaction;
  }
  grab(x: number, y: number) {
    const part = this.player.engine.grab(x, y, this.config().game);
    if (!part) return false;
    this.region = part;
    this.renderPart();
    this.demoEye = undefined;
    this.resume = true;
    this.player.setPaused(true);
    this.nextReaction = this.feedback.reaction;
    this.lastLine = this.feedback.line;
    this.until = performance.now() + 2000;
    el("grabStatus").textContent = "正在捏 · " + areasFor(this.config().formId)[part] + "　松手后回弹";

    return true;
  }
  end() {
    this.player.engine.pinch.release();
    el("grabStatus").textContent = "上次命中 · " + areasFor(this.config().formId)[this.region];
  }
  clear() {
    this.player.engine.pinch.reset();
    this.demoEye = undefined;
    this.until = 0;
    this.nextReaction = "";
    this.resume = false;
  }
  tick(now: number) {
    const grab = this.player.engine.pinch;
    if (!grab.active && this.nextReaction) {
      const name = this.nextReaction;
      this.nextReaction = "";
      this.resume = false;
      this.clip(name);
    } else if (!grab.active && this.resume) {
      this.resume = false;
      this.clip("Idle");
    }
    if (!grab.active && this.demoEye !== undefined) {
      grab.eye = now < this.until ? this.demoEye : undefined;
      if (now >= this.until) this.demoEye = undefined;
    }
    el("previewLine").hidden = !this.lastLine || (!grab.active && now >= this.until);
    el("previewLine").textContent = this.lastLine;
  }
}
