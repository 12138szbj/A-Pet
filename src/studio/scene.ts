import { keyOf, setAuto } from "../shared/lines";
import { propose, readPinch } from "../shared/rules";
import { cycleRange, sequence, referenceProblem, call, waitFor, pinchPreset } from "../shared/actions";
import { durationOf } from "../shared/tempo";
import { GateMemory, outputs, siblings, lanes } from "../shared/graph";
import { describe, languages, kin } from "../shared/behavior";
import { regions, areasFor, type Gesture } from "../shared/types";
import { board, layout } from "./board";
import { connect, graph, next, problem, removeNode, route } from "../shared/graph";
import {
  clamp,
  example,
  compile,
  sourceFor,
  step,
  triggers,
  type Cue,
  type Trigger,
} from "../shared/actions";
import {
  EYE_EXPRESSION_LABELS,
  type PetFormManifest,
  type PetRuntimeConfig,
  type SceneStep,
  type PetScene,
} from "../shared/types";
import type { Player } from "../shared/player";

const tips: Record<Trigger, string> = {
  manual: "同步后右键桌宠，选「演一遍」即可重放。试播只在左侧舞台运行。",
  click: "首击立即反馈。同一组连点仅触发一次单击。",
  carry: "提住不移动时循环末段。",
  stroke: "拖动时切入，松开后转入落地判定。",
  care: "主宠空闲时随机提醒一次，安静模式下暂停。可调整间隔和每条台词权重。",
  stay: "关闭自主活动后循环播放。",
  pinch: "入口按捏住的部位分流，松手后播放对应分支。",
  ask: "从自主活动的子情景进入，沿地面跑到鼠标下方，从等待卡前一个动作开始计时。编辑等待卡来改条件与超时。",
  pat: "在身体上来回滑动鼠标。只划过一次不会触发，睡着时会先起身。",
  rapid: "一组连点计为一次触发。可在计数卡片上调整升级次数。",
  low: "极低落差默认不播动作，编辑或启用当前画布可自定义。",
  land: "达到落地高度，尚未达到眩晕高度。",
  impact: "从高处松手，落地时触发。首段自动用蚊香眼，可单独改眼神。",
  sleep: "打盹 → 躺下 → 熟睡 → 苏醒。躺下和起身各播一次。单击可以叫醒。",
  roam: "开启自主活动后，每轮待机结束时触发。选「保持原地」可只播放姿势。",
};
const byId = (id: string) => document.getElementById(id)!;
const field = (id: string) => byId(id) as HTMLInputElement;
const select = (id: string) => byId(id) as HTMLSelectElement;
const btn = (id: string) => byId(id) as HTMLButtonElement;
const num = (i: number) => String(i + 1).padStart(2, "0");
const motionText = {
  project: "沿地追随",
  cursor: "跟随鼠标",
  jump: "跳跃",
  still: "原地",
  walk: "步行",
  run: "小跑",
};

function voiceStep(line: string, lang: string): SceneStep {
  return { ...step("Idle", 0, line), voice: { lang } };
}
function voiceExample(): PetScene {
  return {
    enabled: true,
    steps: [step("Happy"), voiceStep("今天也要开心！", "zh-CN"), voiceStep("Good to see you!", "en-US")],
    graph: {
      pos: {},
      edges: [
        { from: -1, to: 0, weight: 1 },
        { from: 0, to: 1, weight: 70 },
        { from: 0, to: 2, weight: 30 },
      ],
    },
  };
}
export class SceneEditor {
  gates = new GateMemory();
  zoom = 1;
  sounding = false;
  picked = new Set<number>();
  private origin = { x: 0, y: 0, w: 0, h: 0 };
  private paintSelection() {
    byId("sceneTrack")
      .querySelectorAll<HTMLElement>(".battery")
      .forEach((b) => b.classList.toggle("multi", this.picked.has(Number(b.dataset.node))));
  }
  unpick() {
    this.picked.clear();
    this.paintSelection();
    this.hide();
  }
  deleteSelected() {
    if (!this.picked.size) return;
    if (this.picked.size > 1) {
      this.notify("删除请单选节点，避免误删关联分支。");
      return;
    }
    this.remove([...this.picked][0]);
  }
  group() {
    const s = this.draft,
      g = (s.graph ??= graph(s));
    const ids = [...this.picked].filter((id) => s.steps[id]);
    if (!ids.length) {
      this.add("#pool", undefined, -1);
      return;
    }
    const edges = g.edges.filter((e) => ids.includes(e.to));
    if (
      edges.length !== ids.length ||
      !edges.every((e) => e.from === edges[0].from) ||
      ids.some((i) => s.steps[i].voice || s.steps[i].part) ||
      edges.some((e) => e.branch !== edges[0].branch)
    ) {
      return this.notify("请选择同一入口或动作夹下的并列候选。台词和计数出口独立保留。");
    }
    const from = edges[0].from,
      id =
        s.steps.push({
          ...step("Idle"),
          pool: true,
          label: "动作夹 " + (s.steps.filter((v) => v.pool).length + 1),
        }) - 1;
    const incoming = {
      from,
      branch: edges[0].branch,
      to: id,
      weight: edges.reduce((sum, e) => sum + e.weight, 0),
    };
    g.edges.splice(g.edges.indexOf(edges[0]), 0, incoming);
    for (const e of edges) {
      delete e.branch;
      e.from = id;
      if (g.pos[e.to]) g.pos[e.to].x += 237;
    }
    this.index = id;
    this.picked = new Set([id]);
    this.hide();
    this.commit();
    this.fit();
    this.notify("已分组，原候选总权重保持不变。");
  }
  restore() {
    this.unpick();
    this.gates.clear();
    if (!this.names[this.id]) this.id = Object.keys(this.names)[0] || "sleep";
    this.index = clamp(this.index, 0, Math.max(0, this.draft.steps.length - 1));
  }
  id = "manual";

  path: number[] = [];
  index = 0;
  nodes: Cue[] = [];

  constructor(
    readonly player: Player,
    readonly current: () => PetFormManifest,
    readonly changed: () => void,
    readonly start: (all: boolean) => void,
    readonly stop: () => void,
    readonly notify: (msg: string) => void,
  ) {
    select("stepEye").add(new Option("跟随动作", "-1"));
    for (const eye of EYE_EXPRESSION_LABELS) select("stepEye").add(new Option(eye.name, String(eye.id)));
    for (const [i, n] of Object.entries(languages)) select("language").add(new Option(n, i));
    for (const [k, v] of Object.entries({ any: "任意部位", ...regions }))
      select("targetPart").add(new Option(v, k));
    for (const m of ["", "Shift", "Alt", "Ctrl", "Ctrl+Shift", "Ctrl+Alt", "Alt+Shift", "Ctrl+Alt+Shift"])
      select("mods").add(new Option(m || "无", m));
    for (const k of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
      select("keyCode").add(new Option(k, (/[0-9]/.test(k) ? "Digit" : "Key") + k));
    btn("recovery").onclick = () => this.recovery();
    btn("fallSettings").onclick = () => this.drops();
    for (const [id, k] of [
      ["voiceAsset", "#voice"],
      ["gateAsset", "#gate"],
    ]) {
      this.asset(btn(id), k);
      btn(id).onclick = () => this.add(k);
    }
    this.asset(btn("waitAsset"), "#wait");
    btn("waitAsset").onclick = () => this.add("#wait");
    btn("appendLine").onclick = () => this.add("#voice", undefined, this.index);
    btn("refToggle").onclick = () => {
      byId("refShelf").hidden = !byId("refShelf").hidden;
    };
    btn("swapWait").onclick = () => btn("swapGate").click();
    const changeWait = () => {
      const v = this.draft.steps[this.index];
      if (!v?.wait) return;
      v.wait.kind = select("waitKind").value as typeof v.wait.kind;
      v.wait.seconds = clamp(+field("waitSeconds").value || 1, 0.2, 600);
      this.commit();
    };
    select("waitKind").onchange = field("waitSeconds").onchange = changeWait;
    btn("openRef").onclick = () => this.switchTo(select("refName").value);
    select("refName").onchange = () => {
      const n = this.draft.steps[this.index],
        prev = n.ref;
      n.ref = select("refName").value;
      const err = referenceProblem(this.config);
      if (err) {
        n.ref = prev;
        select("refName").value = prev || "";
        this.notify(err);
        return;
      }
      this.commit();
    };
    btn("passWait").onclick = () => {
      this.player.resolve(true, this.current(), this.gates);
    };
    btn("failWait").onclick = () => {
      this.player.resolve(false, this.current(), this.gates);
    };
    const modal = byId("makeDialog") as HTMLDialogElement,
      proposal = byId("proposal"),
      request = field("requestText");
    let suggestion: PetScene | undefined;
    const clear = () => {
      suggestion = undefined;
      proposal.textContent = "";
      btn("makeApply").disabled = true;
    };
    btn("generate").onclick = () => {
      clear();
      modal.showModal();
    };
    request.oninput = clear;
    for (const [key, hint] of [
      ["空白连点", "当我在桌面空白处点击四下时，宠物跑到鼠标下方"],
      ["时间", "每天15:30 放松，说「喝水啦」"],
      ["间隔", "每隔45分钟求摸摸"],
      ["按键", "全局 Ctrl+Shift+J 跳跃"],
      ["部位", "双击尾巴 开心"],
    ]) {
      const b = document.createElement("button");
      b.className = "mini-btn";
      b.textContent = key;
      b.onclick = () => {
        request.value = hint;
        clear();
      };
      byId("examples").append(b);
    }
    btn("makeCancel").onclick = () => modal.close();
    btn("makePreview").onclick = () => {
      clear();
      try {
        const { scene, summary } = propose(request.value);
        if (
          Object.values(this.config.scenes).some(
            (s) => s.gesture && describe(s.gesture) === describe(scene.gesture!),
          )
        )
          throw Error("已存在相同触发条件，请编辑已有情景或改用其他条件。");
        if (
          scene.steps.some(
            (n) => (n.ref && !this.names[n.ref]) || (!n.ref && !n.voice && !this.player.duration(n.source)),
          )
        )
          throw Error("所需动作或子情景不可用，请先恢复求摸摸或换一个动作");
        suggestion = scene;
        proposal.textContent =
          summary +
          "。仅加入草稿，同步后生效。" +
          (scene.gesture?.kind === "blank" ? "仅检测 Windows 桌面空白，不含图标和其他窗口。" : "");
        btn("makeApply").disabled = false;
      } catch (e) {
        proposal.textContent = String(e);
      }
    };
    btn("makeApply").onclick = () => {
      if (!suggestion) return;
      const id = "combo-" + crypto.randomUUID();
      this.config.scenes[id] = suggestion;
      modal.close();
      this.changed();
      this.switchTo(id);
    };
    byId("toolsRow").append(byId("trash"));
    btn("expandGraph").onclick = () => {
      const full = document.body.classList.toggle("largeGraph");
      btn("expandGraph").textContent = full ? "还原画布" : "大画布";
      window.dispatchEvent(new Event("resize"));
      this.fit();
    };
    btn("zoomIn").onclick = () => this.rescale(this.zoom + 0.1);
    btn("zoomOut").onclick = () => this.rescale(this.zoom - 0.1);
    btn("zoomFit").onclick = () => this.fit();
    btn("tidy").onclick = () => {
      if (this.draft.graph) this.draft.graph.pos = {};
      this.hide();
      this.changed();
      this.renderGraph();
      this.fit();
    };
    btn("clearGate").onclick = () => {
      this.gates.clear();
      this.notify("试播计数已重置");
    };
    btn("swapGate").onclick = () => {
      const g = this.draft.graph;
      if (!g) return;
      const e = outputs(this.draft, this.index);
      if (e.some((v) => v.branch === 0) && e.some((v) => v.branch === 1)) {
        for (const v of e) v.branch = v.branch ? 0 : 1;
        this.commit();
      }
    };
    for (const k of ["gateAfter", "gateReset"])
      field(k).onchange = () => {
        const s = this.draft.steps[this.index];
        s.gate = {
          after: clamp(Math.round(+field("gateAfter").value), 1, 100),
          reset: clamp(+field("gateReset").value, 0, 3600),
        };
        this.commit();
      };
    const storeVoice = () => {
      const s = this.draft.steps[this.index];
      if (!s?.voice) return;
      delete s.suggestion;
      s.line = field("words").value;
      s.voice = { lang: select("language").value };
      readPinch(this.config);
      if (!this.config.links[this.id] && this.id in triggers) this.draft.enabled = true;
      this.changed();
      this.renderGraph();
    };
    btn("suggest").onclick = () => {
      const scene = this.draft,
        owner = scene.graph?.edges.find((e) => e.to === this.index)?.from;
      if (owner === undefined || owner < 0) return this.notify("先把台词连到动作，再按动作配词");
      const n = scene.steps[this.index];
      n.voice = { lang: "zh-CN" };
      setAuto(this.config, n, keyOf(scene, this.id, owner));
      readPinch(this.config);
      this.commit();
    };
    field("words").oninput = storeVoice;
    select("language").onchange = storeVoice;
    const panel = byId("comboInspector"),
      canvas = byId("sceneTrack");
    canvas.addEventListener(
      "wheel",
      (ev) => {
        if ((ev.target as Element).closest("input,textarea,select") || ev.shiftKey) return;
        ev.preventDefault();
        const d = ev.deltaY * (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? canvas.clientHeight : 1);
        this.rescale(this.zoom * Math.exp(-clamp(d, -260, 260) * 0.0018), ev.clientX, ev.clientY);
      },
      { passive: false },
    );
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const x = canvas.scrollLeft,
        y = canvas.scrollTop;
      canvas.onpointermove = (m) => {
        canvas.scrollTo(x + e.clientX - m.clientX, y + e.clientY - m.clientY);
      };
      canvas.onlostpointercapture = () => {
        canvas.onpointermove = null;
      };
    });
    select("trigger").onchange = () => this.switchTo(select("trigger").value);
    btn("newScene").onclick = () => this.settings(true);
    btn("sceneSettings").onclick = () => this.settings(false);
    btn("closeProps").onclick = () => this.hide();
    btn("trash").onclick = () => {
      if (panel.hidden) {
        this.notify("将节点拖到这里，或先点选节点。");
        return;
      }
      this.remove(this.index);
    };
    btn("deleteStep").onclick = () => this.remove(this.index);
    btn("previewScene").onclick = () => {
      this.hide();
      this.start(true);
    };
    field("nodeName").oninput = () => {
      this.draft.steps[this.index].label = field("nodeName").value;
      this.changed();
      this.renderGraph();
    };
    window.addEventListener("resize", () => this.place());
    canvas.onscroll = () => this.place();
    window.addEventListener("pointerdown", (ev) => {
      if (panel.hidden || (ev.target as Element).closest("#comboInspector,dialog,.battery,#trash")) return;
      this.hide();
    });
    window.addEventListener("keydown", (ev) => {
      if (document.body.dataset.panel !== "scene" || document.querySelector("dialog[open]")) return;
      if (ev.key === "Escape") this.hide();
      if (ev.ctrlKey) canvas.classList.add("cutting");
      if ((ev.target as HTMLElement).matches("input,select,textarea")) return;
    });
    window.addEventListener("keyup", (e) => {
      if (!e.ctrlKey) canvas.classList.remove("cutting");
    });
    window.addEventListener("blur", () => canvas.classList.remove("cutting"));
    canvas.ondragover = (ev) => {
      if (ev.dataTransfer?.types.includes("application/x-pet-action")) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
        canvas.classList.add("over");
      }
    };
    canvas.ondragleave = () => canvas.classList.remove("over");
    canvas.ondrop = (ev) => {
      ev.preventDefault();
      canvas.classList.remove("over");
      const source = ev.dataTransfer?.getData("application/x-pet-action");
      if (!source) return;
      const r = (canvas.querySelector(".surface") ?? canvas).getBoundingClientRect(),
        node = (ev.target as Element).closest<HTMLElement>(".battery");
      this.add(
        source,
        {
          x: Math.max(14, (ev.clientX - r.left) / this.zoom - 72),
          y: Math.max(6, (ev.clientY - r.top) / this.zoom - 26),
        },
        node ? Number(node.dataset.node) : undefined,
      );
    };
    this.asset(btn("poolAsset"), "#pool");
    btn("poolAsset").onclick = () => this.add("#pool");
    const dialog = byId("cutDialog") as HTMLDialogElement;
    btn("cutStep").onclick = () => {
      const cue = this.nodes[this.index];
      const duration = this.player.duration(cue.clip);
      byId("cutTitle").textContent = "第 " + (this.index + 1) + " 段 · " + this.player.name(cue.clip);
      field("cutIn").value = String(+cue.edit.inTime.toFixed(4));
      field("cutOut").value = String(+cue.edit.outTime.toFixed(4));
      field("cutReverse").checked = cue.edit.reverse;
      byId("cutLength").textContent = "全长 " + duration.toFixed(4) + " s";
      byId("cutError").textContent = "";
      dialog.showModal();
    };
    btn("cancelCut").onclick = () => dialog.close();
    btn("inheritCut").onclick = () => {
      delete this.draft.steps[this.index].cut;
      dialog.close();
      this.commit();
    };
    btn("applyCut").onclick = () => {
      const cue = this.nodes[this.index];
      const duration = this.player.duration(cue.clip);
      const a = field("cutIn").valueAsNumber,
        b = field("cutOut").valueAsNumber;
      if (!(a >= 0 && b <= duration + 0.0001 && b - a >= Math.min(duration, 0.01) - 0.00001)) {
        byId("cutError").textContent = "请在素材时长内选择至少 0.01 秒，出点需晚于入点。";
        return;
      }
      this.draft.steps[this.index].cut = {
        clip: cue.clip,
        ...(this.draft.steps[this.index].cut?.speed
          ? { speed: this.draft.steps[this.index].cut?.speed }
          : {}),
        inTime: a,
        outTime: Math.min(b, duration),
        reverse: field("cutReverse").checked,
      };
      dialog.close();
      this.commit();
    };
    for (const name of [
      "stepSource",
      "stepPlay",
      "stepHold",
      "stepMax",
      "stepSpeed",
      "stepFade",
      "newJump",
      "stepMotion",
      "stepEye",
      "stepAngle",
    ]) {
      byId(name).onchange = () => this.read(name);
    }
  }
  get config(): PetRuntimeConfig {
    return this.player.config();
  }
  get draft(): PetScene {
    return (this.config.scenes[this.id] ??= example(this.id as Trigger, this.config));
  }
  get names(): Record<string, string> {
    return {
      ...Object.fromEntries(
        Object.entries(triggers).filter(([k]) => !this.config.behavior.hidden.includes(k)),
      ),
      ...Object.fromEntries(
        Object.entries(this.config.scenes)
          .filter(([k]) => k.startsWith("combo-"))
          .map(([id, s]) => [id, s.title || "我的情景"]),
      ),
    };
  }
  hide() {
    byId("comboInspector").hidden = true;
    byId("sceneTrack").querySelector(".active")?.classList.remove("active");
  }
  private place() {
    const p = byId("comboInspector");
    if (p.hidden) return;
    const n = byId("sceneTrack").querySelector<HTMLElement>('[data-node="' + this.index + '"]');
    if (!n) {
      this.hide();
      return;
    }
    const r = n.getBoundingClientRect();
    const x = r.right + 12 + p.offsetWidth < innerWidth - 12 ? r.right + 12 : r.left - p.offsetWidth - 12;
    p.style.left = clamp(x, 8, innerWidth - p.offsetWidth - 8) + "px";
    p.style.top = clamp(r.top - p.offsetHeight * 0.55, 56, innerHeight - p.offsetHeight - 90) + "px";
  }
  switchTo(id: string) {
    this.unpick();
    this.origin = { x: 0, y: 0, w: 0, h: 0 };
    this.id = id;
    this.zoom = 1;
    this.gates.clear();
    btn("zoomFit").textContent = "适配";
    this.index = 0;
    byId("sceneTrack").scrollTo(0, 0);
    this.start(false);
    if (this.draft.steps.length >= 4) this.fit();
  }
  private events() {
    return Object.keys(this.config.links).filter((k) => this.config.links[k] === this.id);
  }
  private settings(create: boolean) {
    const cfg = this.config,
      dialog = byId("sceneDialog") as HTMLDialogElement,
      own = this.id.startsWith("combo-"),
      custom = create || own;
    const name = field("sceneName"),
      event = select("sceneEvent"),
      note = byId("sceneNote");
    byId("sceneHeading").textContent = create ? "新建情景" : this.names[this.id];
    name.value = create ? "" : this.names[this.id];
    byId("nameWrap").hidden = !custom;
    byId("templateWrap").hidden = !create;
    select("template").value = "empty";
    btn("removeScene").hidden = create || (!own && ["manual", "sleep"].includes(this.id));
    btn("resetScene").hidden = create || own;
    btn("removeScene").textContent = "删除情景";
    byId("eventWrap").hidden = !custom && this.id === "sleep";
    event.replaceChildren();
    const rule = own && !create ? this.draft.gesture : undefined;
    field("careMin").value = String(cfg.care.min);
    field("careMax").value = String(cfg.care.max);
    const rapid = cfg.behavior.rapid;
    field("taps").value = String(rapid.taps);
    field("windowMs").value = String(rapid.window);
    field("coolMs").value = String(rapid.cooldown);
    if (custom) {
      event.add(new Option("仅手动演示", ""));
      for (const [k, label] of Object.entries(triggers)) if (k !== "sleep") event.add(new Option(label, k));
      for (const [k, label] of Object.entries(kin))
        event.add(new Option("自定义 · " + label, "gesture:" + k));
      event.value = create ? "" : rule ? "gesture:" + rule.kind : this.events()[0] || "";
    } else {
      event.add(new Option("使用此画布", "self"));
      if (!["sleep", "manual"].includes(this.id))
        event.add(new Option(this.id === "low" ? "无动作 · 直接放下" : "停用此情景", "default"));
      if (cfg.links[this.id]) event.add(new Option("目前使用 · " + this.names[cfg.links[this.id]], "keep"));
      event.value = cfg.links[this.id] ? "keep" : this.draft.enabled ? "self" : "default";
    }
    const areas = areasFor(this.config.formId);
    select("targetPart").replaceChildren(
      new Option("任意部位", "any"),
      ...Object.entries(areas).map(([id, title]) => new Option(title, id)),
    );
    select("targetPart").value = rule?.part || "any";
    select("mods").value = rule?.mods || "";
    select("keyCode").value = rule?.code || "KeyG";
    field("holdMs").value = String(rule?.ms || 600);
    field("clockTime").value = rule?.time || "12:00";
    field("minutes").value = String(rule?.minutes || 30);
    field("blankCount").value = String(rule?.count || 4);
    field("blankMs").value = String(rule?.kind === "blank" ? rule.ms : 1500);
    field("globalKey").checked = !!rule?.global;
    const explain = () => {
      const kind = event.value.split(":")[1],
        gesture = !!kind;
      const special = ["blank", "interval", "clock"].includes(kind);
      byId("gestureParams").hidden = !gesture || special;
      byId("ruleParams").hidden = !special && kind !== "key";
      for (const [fieldName, v] of Object.entries({
        clockWrap: "clock",
        blankWrap: "blank",
        blankMsWrap: "blank",
        intervalWrap: "interval",
        globalWrap: "key",
      }))
        byId(fieldName).hidden = kind !== v;
      byId("letterWrap").hidden = kind !== "key";
      byId("partWrap").hidden = kind === "key";
      byId("msWrap").hidden = kind !== "hold";
      byId("careParams").hidden = !(custom ? event.value === "care" : this.id === "care");
      byId("rapidParams").hidden = !(custom ? event.value === "rapid" : this.id === "rapid");
      if ((kind === "right" || kind === "key") && !select("mods").value) select("mods").value = "Shift";
      note.textContent = special
        ? kind === "blank"
          ? "只检测桌面空白，同一位置半径 32 像素内连点，图标及应用内点击不计。"
          : "按本机时间触发，睡眠或正在互动时跳过。"
        : gesture
          ? kind === "key"
            ? "默认仅桌宠窗口生效。勾选全局后仅注册此组合，若冲突需改键。"
            : "按住修饰键再点击目标部位。Ctrl + 左键留给捏捏。指定部位优先于任意部位。"
          : custom
            ? event.value
              ? "该事件改用此画布，之前的画布仍可找回。"
              : "同步后点击工作台的「桌面演示」手动播放。"
            : tips[this.id as Trigger];
    };
    event.onchange = explain;
    explain();
    btn("cancelScene").onclick = () => dialog.close();
    btn("resetScene").textContent = "还原默认";
    btn("resetScene").onclick = () => {
      if (btn("resetScene").textContent !== "确认还原") {
        btn("resetScene").textContent = "确认还原";
        return;
      }
      cfg.scenes[this.id] = this.id === "pinch" ? pinchPreset(cfg) : example(this.id as Trigger, this.config);
      delete cfg.links[this.id];
      dialog.close();
      this.changed();
      this.switchTo(this.id);
    };
    btn("removeScene").onclick = () => {
      if (create || ["sleep", "manual"].includes(this.id)) return;
      if (btn("removeScene").textContent !== "确认删除") {
        btn("removeScene").textContent = "确认删除";
        note.textContent = own
          ? "删除后恢复关联事件。动作库不变。"
          : "清除本画布并停用该事件。可以用「恢复」找回默认示例。";
        return;
      }
      if (
        Object.keys(this.names).some(
          (k) =>
            k !== this.id && (cfg.scenes[k] ?? example(k as Trigger)).steps.some((n) => n.ref === this.id),
        )
      ) {
        note.textContent = "其他情景引用了此子情景，请先移除引用或选择停用。";
        return;
      }
      if (!own) {
        cfg.behavior.hidden.push(this.id);
        delete cfg.links[this.id];
      }
      for (const k of this.events()) delete cfg.links[k];
      delete cfg.scenes[this.id];
      dialog.close();
      this.changed();
      this.switchTo("manual");
    };
    btn("applyScene").onclick = () => {
      const label = name.value.trim();
      if (
        custom &&
        (!label ||
          Object.entries({ ...triggers, ...this.names }).some(
            ([k, v]) => v === label && (create || k !== this.id),
          ))
      ) {
        note.textContent = "请输入不重复的情景名称。";
        return;
      }
      const kind = event.value.split(":")[1] as Gesture["kind"];
      let gesture: Gesture | undefined;
      if (kind) {
        gesture = {
          kind,
          mods: select("mods").value,
          part: kind === "key" ? "any" : (select("targetPart").value as Gesture["part"]),
          code: select("keyCode").value,
          ms: clamp(+field("holdMs").value || 600, 200, 6000),
        };
        if ((kind === "key" || kind === "right") && !gesture.mods) {
          note.textContent = "请至少选择一个修饰键，保留普通右键轮盘。";
          return;
        }
        if (["click", "double", "hold"].includes(kind) && gesture.mods === "Ctrl") {
          note.textContent = "Ctrl + 左键已用于捏捏，请改用其他组合。";
          return;
        }
        if (kind === "clock") {
          gesture.time = field("clockTime").value;
          if (!gesture.time) {
            note.textContent = "请选择时刻";
            return;
          }
        }
        if (kind === "interval") gesture.minutes = clamp(Math.round(+field("minutes").value || 30), 1, 1440);
        if (kind === "blank") {
          gesture.count = clamp(Math.round(+field("blankCount").value || 4), 1, 10);
          gesture.ms = clamp(+field("blankMs").value || 1500, 200, 5000);
        }
        if (kind === "key") gesture.global = field("globalKey").checked;
        const used = Object.entries(cfg.scenes).find(
          ([k, v]) => (create || k !== this.id) && v.gesture && describe(v.gesture) === describe(gesture!),
        );
        if (used) {
          note.textContent = "此组合已用于「" + used[1].title + "」";
          return;
        }
      }
      if (!byId("careParams").hidden) {
        cfg.care.min = clamp(+field("careMin").value || 0.1, 0.1, 1440);
        cfg.care.max = clamp(+field("careMax").value || cfg.care.min, cfg.care.min, 1440);
      }
      if (!byId("rapidParams").hidden) {
        rapid.taps = clamp(Math.round(+field("taps").value || 3), 2, 10);
        rapid.window = clamp(+field("windowMs").value, 200, 5000);
        rapid.cooldown = clamp(+field("coolMs").value, 0, 15000);
      }
      if (create) {
        const t = select("template").value;
        const data: PetScene =
          t === "copy"
            ? structuredClone(this.draft)
            : t === "pool"
              ? example("pat", cfg)
              : t === "roam" || t === "rapid"
                ? example(t, cfg)
                : t === "voice"
                  ? voiceExample()
                  : { enabled: true, steps: [] };
        this.id = "combo-" + crypto.randomUUID();
        cfg.scenes[this.id] = data;
      }
      if (custom) {
        delete this.draft.muted;
        this.draft.title = label;
        this.draft.enabled = true;
        this.draft.gesture = gesture;
        for (const k of this.events()) delete cfg.links[k];
        if (event.value && !gesture) {
          cfg.behavior.hidden = cfg.behavior.hidden.filter((k) => k !== event.value);
          cfg.links[event.value] = this.id;
        }
      } else if (event.value !== "keep" && this.id !== "sleep") {
        this.draft.enabled = event.value === "self";
        this.draft.muted = !this.draft.enabled;
        delete cfg.links[this.id];
      }
      dialog.close();
      this.changed();
      this.switchTo(this.id);
    };
    dialog.showModal();
    if (custom) name.select();
  }
  private recovery() {
    const dialog = byId("restoreDialog") as HTMLDialogElement,
      ct = byId("restoreList");
    ct.replaceChildren();
    for (const k of this.config.behavior.hidden) {
      const b = document.createElement("button");
      b.textContent = "恢复 · " + triggers[k as Trigger];
      b.onclick = () => {
        this.config.behavior.hidden = this.config.behavior.hidden.filter((i) => i !== k);
        dialog.close();
        this.changed();
        this.switchTo(k);
      };
      ct.append(b);
    }
    btn("cancelRestore").onclick = () => dialog.close();
    dialog.showModal();
  }
  private drops() {
    const dialog = byId("dropDialog") as HTMLDialogElement,
      c = this.config.behavior.drop;
    const low = field("lowPx"),
      high = field("highPx");
    low.value = String(c.low);
    high.value = String(c.high);
    const read = () => {
      const valid = +low.value >= 1 && +high.value > +low.value && +high.value <= 8000;
      byId("dropNote").textContent = valid
        ? "低于 " +
          low.value +
          " px 轻放，达到 " +
          low.value +
          " px 落地，达到 " +
          high.value +
          " px 摔晕。点下方情景进入画布。"
        : "上限须大于下限，范围 1 到 8000。";
      btn("saveDrop").disabled = !valid;
      return valid;
    };
    low.oninput = high.oninput = read;
    read();
    const save = () => {
      if (!read()) return false;
      c.low = +low.value;
      c.high = +high.value;
      this.changed();
      dialog.close();
      return true;
    };
    btn("saveDrop").onclick = save;
    btn("noDrop").onclick = () => dialog.close();
    const ct = byId("dropLinks");
    ct.replaceChildren();
    for (const id of ["low", "land", "impact"] as const) {
      const b = document.createElement("button"),
        used = this.config.links[id] || id;
      b.textContent =
        triggers[id] +
        " · " +
        (this.config.behavior.hidden.includes(id)
          ? "已删除 · 恢复"
          : this.config.links[id]
            ? this.names[used]
            : (this.config.scenes[id] ?? example(id)).enabled
              ? "编辑画布"
              : "无动作 · 编辑后启用");
      b.onclick = () => {
        if (!read()) return;
        this.config.behavior.hidden = this.config.behavior.hidden.filter((v) => v !== id);
        if (save()) this.switchTo(used);
      };
      ct.append(b);
    }
    dialog.showModal();
  }
  asset(el: HTMLElement, source: string) {
    el.draggable = true;
    el.ondragstart = (ev) => {
      if (document.body.dataset.panel !== "scene" || !ev.dataTransfer) {
        ev.preventDefault();
        return;
      }
      this.hide();
      ev.dataTransfer.setData("application/x-pet-action", source);
      ev.dataTransfer.effectAllowed = "copy";
    };
    el.ondragend = () => byId("sceneTrack").classList.remove("over");
  }
  add(source: string, point?: { x: number; y: number }, target?: number) {
    const s = this.draft,
      g = (s.graph ??= graph(s)),
      pool = ["#pool", "#gate"].includes(source),
      voice = source === "#voice";
    const ref = source.startsWith("#ref:") ? source.slice(5) : "",
      waiting = source === "#wait";
    if (ref && (!this.names[ref] || ref === this.id)) return this.notify("不能引用当前情景");
    if (!ref && !waiting && !pool && !voice && !this.player.duration(source)) return;
    if (
      this.id === "sleep" &&
      target !== undefined &&
      target >= 0 &&
      !pool &&
      !voice &&
      !ref &&
      !waiting &&
      s.steps[target].phase
    ) {
      if (target < 0) {
        this.notify("睡眠保留四段。将动作拖到要替换的节点上。");
        return;
      }
      const old = s.steps[target];
      old.source = source;
      delete old.cut;
      delete old.label;
      this.index = target;
      this.commit();
      return;
    }
    if (s.steps.length >= 256) {
      this.notify("此情景已达 256 个节点。");
      return;
    }
    let from = target ?? (s.steps.length ? this.index : -1);
    if (!s.steps[from]) from = -1;
    if (s.steps[from]?.voice) from = g.edges.find((e) => e.to === from)?.from ?? -1;
    if (voice && (from < 0 || s.steps[from]?.pool || s.steps[from]?.wait || s.steps[from]?.ref)) {
      this.notify("先点选一个动作，或将台词直接拖到动作卡片上。");
      return;
    }
    const original = this.player.original(source);
    const item = ref
      ? call(ref)
      : waiting
        ? waitFor()
        : voice
          ? voiceStep("", "zh-CN")
          : step(
              pool ? "Idle" : source,
              0,
              "",
              original === "Jump"
                ? "jump"
                : original === "Run"
                  ? "run"
                  : original === "Walk"
                    ? "walk"
                    : "still",
            );
    if (pool) {
      item.pool = true;
      item.label = source === "#gate" ? "计数分支" : "动作夹";
      if (source === "#gate") item.gate = { after: 3, reset: 30 };
    }
    if (voice) setAuto(this.config, item, keyOf(s, this.id, from));
    const i = s.steps.push(item) - 1;
    if (ref) {
      const cycle = referenceProblem(this.config);
      if (cycle) {
        s.steps.pop();
        this.notify(cycle);
        return;
      }
    }
    const err = connect(s, from, i);
    if (err) {
      s.steps.pop();
      this.notify(err);
      return;
    }
    this.index = i;
    this.picked = new Set([i]);
    if (point && target === undefined) g.pos[i] = point;
    this.hide();
    if (!point && (waiting || voice || ref)) byId("comboInspector").hidden = false;
    this.commit();
    this.place();
    byId("sceneTrack")
      .querySelector('[data-node="' + i + '"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  private alignSurface() {
    const surface = byId("sceneTrack").querySelector<HTMLElement>(".surface");
    if (!surface) return;
    const p = this.origin,
      z = this.zoom;
    Object.assign(surface.style, {
      left: p.x / z + "px",
      top: p.y / z + "px",
      minWidth: Math.max(0, p.w / z) + "px",
      minHeight: Math.max(0, p.h / z) + "px",
    });
  }
  private rescale(v: number, px?: number, py?: number) {
    const canvas = byId("sceneTrack"),
      surface = canvas.querySelector<HTMLElement>(".surface");
    if (!surface) return;
    const r = surface.getBoundingClientRect(),
      c = canvas.getBoundingClientRect();
    const x = px ?? c.left + canvas.clientWidth / 2,
      y = py ?? c.top + canvas.clientHeight / 2;
    const z = clamp(v, 0.22, 3.2);
    const dx = x - c.left - canvas.clientLeft - ((x - r.left) * z) / this.zoom;
    const dy = y - c.top - canvas.clientTop - ((y - r.top) * z) / this.zoom;
    this.zoom = z;
    this.origin = {
      x: Math.max(dx, 0),
      y: Math.max(dy, 0),
      w: canvas.clientWidth + Math.max(-dx, 0),
      h: canvas.clientHeight + Math.max(-dy, 0),
    };
    this.renderGraph();
    canvas.scrollTo(Math.max(0, -dx), Math.max(0, -dy));
    this.place();
    btn("zoomFit").textContent = Math.round(z * 100) + "%";
  }
  private fit() {
    const canvas = byId("sceneTrack"),
      surface = canvas.querySelector<HTMLElement>(".surface");
    if (!surface || !canvas.clientWidth) return;
    this.rescale(
      Math.min(
        1,
        (canvas.clientWidth - 15) / parseFloat(surface.style.width),
        (canvas.clientHeight - 14) / parseFloat(surface.style.height),
      ),
    );
    this.origin = { x: 0, y: 0, w: 0, h: 0 };
    this.alignSurface();
    canvas.scrollTo(0, 0);
    this.place();
  }
  private remove(i: number) {
    if (!this.draft.steps[i]) return;
    this.unpick();
    removeNode(this.draft, i);
    this.index = Math.max(0, Math.min(i, this.draft.steps.length - 1));
    this.commit();
  }
  validate() {
    const referenceError = referenceProblem(this.config);
    if (referenceError) return referenceError;
    for (const [k, s] of Object.entries(this.config.scenes)) {
      const err = problem(s);
      if (err) return (this.names[k] || k) + " · " + err;
      if (
        s.steps.some(
          (v) =>
            !v.pool && !v.voice && !this.player.duration(sourceFor(v.source, this.config, this.current())),
        )
      )
        return this.names[k] + " · 有动作不可用";
    }
    return "";
  }
  audition(all: boolean) {
    const s = this.draft;
    if (!s.steps.length) return [];
    this.sounding = all;
    const n = s.steps[this.index];
    if (!all && n.voice) {
      const source = graph(s).edges.find((e) => e.to === this.index)?.from;
      if (source === undefined) return [];
      this.path = [source];
      return [{ ...this.nodes[source], line: n.line, voice: n.voice, voiceIndex: this.index }];
    }
    if (all && problem(s)) return [];
    const cues = sequence(
      this.config,
      this.id,
      this.current(),
      this.player.duration,
      all ? this.gates : new GateMemory(),
      { exact: true, node: all ? undefined : this.index, preview: !all },
    );
    const list = !all && n.pool ? cues.slice(0, 1) : cues;
    this.path = list.map((c) => c.card ?? this.index);
    return list;
  }
  private renderGraph() {
    lanes(this.draft);
    const s = this.draft,
      g = graph(s),
      sleep = false,
      pos = layout(g, s.steps.length);
    const label = (i: number) =>
      s.steps[i].label ||
      (s.steps[i].ref
        ? "↳ " + (this.names[s.steps[i].ref!] || "缺失情景")
        : s.steps[i].wait
          ? "等待回应"
          : "") ||
      (s.steps[i].pool
        ? "动作夹"
        : s.steps[i].voice
          ? "台词 · " + s.steps[i].voice!.lang
          : this.player.name(this.nodes[i].clip));
    const cards = s.steps.map((v, i) => {
      const count = outputs(s, i).length;
      const incoming = g.edges.filter((e) => e.to === i && s.steps[e.from]?.pool);
      const weight = incoming.map((e) => "权重 " + e.weight).join(" / ");
      return {
        id: i,
        name: num(i) + "  " + label(i),
        detail: v.ref
          ? "子情景 · 打开编辑"
          : v.wait
            ? "完成 / 超时 " + v.wait.seconds + "s"
            : v.part
              ? "按部位分支"
              : v.gate
                ? "常规 " + v.gate.after + " 次后升级"
                : v.voice
                  ? v.line || "静默"
                  : v.pool
                    ? count + " 个候选"
                    : motionText[v.motion] +
                      " · " +
                      (v.rounds ? "随机整轮" : this.nodes[i].seconds.toFixed(2) + " s") +
                      (outputs(s, i, true).length ? " · 言" : ""),
        input: true,
        speech: !(v.voice || v.pool || v.ref || v.wait),
        dialogue: !!v.voice,
        output: !v.voice,
        pos: pos[i],
      };
    });
    cards.unshift({
      id: -1,
      name: this.names[this.id],
      detail: sleep ? "固定四段" : "开始播放",
      input: false,
      speech: false,
      dialogue: false,
      output: true,
      pos: pos[-1],
    });
    board(byId("sceneTrack"), {
      cards,
      zoom: this.zoom,
      chip: (e) => {
        const a = s.steps[e.from],
          voice = !!s.steps[e.to].voice;
        const group = siblings(s, e, g.edges);
        const single = group.length === 1;
        const tag = a?.gate ? (e.branch ? "升级" : "常规") : a?.wait ? (e.branch ? "超时" : "完成") : "";
        const pct = single
          ? (e.chance ?? 100)
          : (e.weight * 100) / group.filter((k) => !k.disabled).reduce((v, k) => v + k.weight, 0);
        return {
          label: e.disabled
            ? "备用"
            : tag +
              (tag && pct === 100
                ? ""
                : " " + (pct > 0 && pct < 0.1 ? "<0.1" : String(+pct.toFixed(1))) + "%"
              ).trim(),
          locked: false,
          voice,
          chance: single,
        };
      },
      swap: (e) => {
        e.branch = e.branch ? 0 : 1;
        this.commit();
      },
      weight: (e, value) => {
        s.graph ??= g;
        const single = siblings(s, e).length === 1;
        if (single) e.chance = value;
        else e.weight = value;
        delete e.disabled;
        this.commit();
      },
      clear: () => this.unpick(),
      trash: (i) => this.remove(i),
      active: byId("comboInspector").hidden ? -2 : this.index,
      edges: g.edges,
      pick: (i, add) => {
        if (i >= 0 && add) {
          this.hide();
          if (this.picked.has(i)) this.picked.delete(i);
          else this.picked.add(i);
          this.paintSelection();
          return;
        }
        this.picked.clear();
        if (i < 0) {
          this.hide();
          this.notify("从入口播放请点击「试播情景」。");
        } else {
          this.index = i;
          this.picked.add(i);
          byId("comboInspector").hidden = false;
          this.start(false);
          this.place();
        }
      },
      move: (i, p) => {
        (s.graph ??= g).pos[i] = p;
        this.place();
        this.changed();
      },
      link: sleep
        ? undefined
        : (a, b) => {
            const err = connect(s, a, b);
            if (err) this.notify(err);
            else {
              this.index = b;
              this.commit();
            }
          },
      unlink: sleep
        ? undefined
        : (e) => {
            (s.graph ??= g).edges = g.edges.filter((x) => x !== e);
            this.commit();
          },
    });
    this.alignSurface();
    this.paintSelection();
    byId("sceneTrack")
      .querySelectorAll<HTMLElement>(".battery")
      .forEach((el) => {
        const card = s.steps[+el.dataset.node!];
        el.classList.add(
          card?.ref
            ? "linked"
            : card?.wait
              ? "conditional"
              : card?.gate
                ? "gate"
                : card?.voice
                  ? "voice"
                  : card?.pool
                    ? "folder"
                    : "action",
        );
      });
    const weights = byId("weights");
    weights.replaceChildren();
    for (const e of g.edges.filter(
      (e) =>
        !s.steps[e.from]?.gate &&
        !s.steps[e.from]?.wait &&
        !s.steps[e.to].part &&
        (e.from === this.index || e.to === this.index) &&
        outputs(s, e.from, !!s.steps[e.to].voice).length > 1,
    )) {
      const row = document.createElement("label"),
        input = document.createElement("input");
      input.type = "number";
      input.min = "1";
      input.max = "10000";
      input.value = String(e.weight);
      input.onchange = () => {
        e.weight = clamp(Math.round(+input.value || 1), 1, 10000);
        this.commit();
      };
      const total = outputs(s, e.from, !!s.steps[e.to].voice).reduce((sum, n) => sum + n.weight, 0);
      row.append(
        (e.from === -1 ? "入口" : num(e.from)) + " → " + num(e.to) + " " + label(e.to) + " · 权重 ",
        input,
        " " + ((e.weight / total) * 100).toFixed(1) + "%",
      );
      weights.append(row);
    }
  }
  private read(name: string) {
    const s = this.draft.steps[this.index];
    if (name === "stepSource") {
      delete s.cut;
      if (["开心 A", "开心 B", "放松"].includes(s.label || "")) delete s.label;
    }
    if (name === "stepSource") s.source = select("stepSource").value;
    const kind = select("stepPlay").value;
    let min = clamp(+field("stepHold").value || 2, 0.1, 600),
      max = clamp(+field("stepMax").value || Math.max(5, min), min, 600);
    if (kind === "cycles") {
      min = Math.max(1, Math.round(min));
      max = Math.max(min, Math.round(max));
    }
    s.hold = kind === "once" ? 0 : min;
    s.rounds = kind === "cycles" || kind === "seconds" ? { kind, min, max } : undefined;
    s.fade = field("stepFade").value === "" ? undefined : clamp(+field("stepFade").value, 0, 1.5);
    s.newJump = field("newJump").checked || undefined;
    s.motion = select("stepMotion").value as SceneStep["motion"];
    s.speed = clamp(+field("stepSpeed").value || 1, 0.05, 8);
    s.angle = +select("stepAngle").value;
    s.eye = +select("stepEye").value;
    if (name === "stepSource" && this.id !== "sleep") {
      const original = this.player.original(s.source);
      s.motion = ["@jump", "Jump"].includes(original)
        ? "jump"
        : ["@run", "Run"].includes(original)
          ? "run"
          : ["@walk", "Walk"].includes(original)
            ? "walk"
            : "still";
    }
    this.commit();
  }
  private commit(enable = true) {
    if (enable) {
      this.gates.clear();
      if (!this.config.links[this.id] && this.id in triggers) {
        this.draft.enabled = true;
        delete this.draft.muted;
      }
      this.stop();
    }
    if (this.id === "pinch") readPinch(this.config);
    this.changed();
    if (enable) this.start(false);
    else this.refresh();
  }
  private status() {
    const s = this.draft,
      error = problem(s);
    const name = (k: string) => triggers[k as Trigger];
    const event = s.gesture ? describe(s.gesture) : this.events().map(name).join("、");
    const note = this.id.startsWith("combo-")
      ? event || "仅手动演示"
      : this.config.links[this.id]
        ? "已改用 " + this.names[this.config.links[this.id]]
        : s.enabled
          ? "已启用"
          : "已停用 · 编辑后启用";
    byId("sceneStatus").textContent = error || note;
    byId("sceneStatus").classList.toggle("invalid", !!error);
    btn("previewScene").disabled = !!error;
    byId("sceneTip").textContent = s.steps.some((n) => n.gate || n.wait)
      ? "点线标改概率 · Shift 点线标切换分支 · Ctrl 断开"
      : this.id === "sleep"
        ? "拖到原四段可替换 · 从端口连出新分支"
        : !s.steps.length
          ? "从右侧拖入第一个动作，入口会自动连上。"
          : "滚轮缩放 · 中键平移 · Shift 多选 · Ctrl 点线断开";
    byId("trash").hidden = false;
    byId("partsBox").hidden = document.body.dataset.panel !== "scene";
    btn("recovery").hidden = !this.config.behavior.hidden.length;
  }
  refresh() {
    const cfg = this.config,
      form = this.current(),
      names = this.names;
    if (!Object.hasOwn(names, this.id)) {
      this.id = "manual";
      this.hide();
    }
    const scene = this.draft,
      sleep = false;
    const keys = select("trigger");
    keys.replaceChildren();
    for (const [id, label] of Object.entries(names)) keys.add(new Option(label, id));
    keys.value = this.id;
    const list = Object.entries(names).filter(([id]) => id !== this.id);
    byId("refShelf").replaceChildren(
      ...list.map(([id, name]) => {
        const b = document.createElement("button");
        b.textContent = "↳ " + name;
        b.dataset.sceneId = id;
        b.title = "拖入父情景，或单击追加";
        this.asset(b, "#ref:" + id);
        b.onclick = () => this.add("#ref:" + id);
        return b;
      }),
    );
    select("refName").replaceChildren(...list.map(([id, name]) => new Option(name, id)));
    this.index = clamp(this.index, 0, Math.max(0, scene.steps.length - 1));
    this.nodes = compile(
      scene,
      scene.steps.map((_, i) => i),
      this.id,
      cfg,
      form,
      this.player.duration,
    );
    this.status();
    this.renderGraph();
    const s = scene.steps[this.index];
    if (!s) {
      this.hide();
      return;
    }
    byId("stepLabel").textContent = sleep
      ? ["站立打盹", "躺下", "熟睡", "苏醒"][this.index]
      : num(this.index) + (s.gate ? " 计数" : s.voice ? " 台词" : s.pool ? " 动作夹" : " 动作");
    btn("deleteStep").hidden = sleep;
    byId("nodeParams").hidden = !!(s.pool || s.voice || s.ref || s.wait);
    byId("waitParams").hidden = !s.wait;
    byId("refParams").hidden = !s.ref;
    if (s.wait) {
      select("waitKind").value = s.wait.kind;
      field("waitSeconds").value = String(s.wait.seconds);
      byId("stepLabel").textContent = "等待回应";
    }
    if (s.ref) {
      select("refName").value = s.ref;
      byId("stepLabel").textContent = "子情景";
    }
    byId("gateParams").hidden = !s.gate;
    byId("speechParams").hidden = !s.voice;
    if (s.gate) {
      field("gateAfter").value = String(s.gate.after);
      field("gateReset").value = String(s.gate.reset);
    }
    if (s.voice) {
      field("words").value = s.line;
      select("language").value = s.voice.lang;
      byId("speechNote").textContent = "按连线权重选一条，使用所选语言填写内容。";
    }

    field("nodeName").value = s.label || "";
    this.place();
    if (s.pool || s.voice || s.ref || s.wait) return;
    const sources = select("stepSource");
    sources.replaceChildren();
    const group = (label: string, items: [string, string][]) => {
      if (!items.length) return;
      const g = document.createElement("optgroup");
      g.label = label;
      for (const [key, name] of items) g.append(new Option(name, key));
      sources.append(g);
    };
    group(
      "GIF · 导入的素材",
      cfg.gifs.map((g) => [g.id, g.label]),
    );
    group(
      "个人动作",
      cfg.slices.map((t) => [t.id, t.label]),
    );
    group(
      "外部动作模块",
      cfg.modules.map((m) => [m.id, m.label]),
    );
    group(
      "模型与衍生动作",
      this.player.engine
        .getClipNames()
        .filter((n) => !n.startsWith("motion:"))
        .map((n) => [n, n]),
    );
    sources.value = sourceFor(s.source, cfg, form);
    const split = s.cut?.clip === this.nodes[this.index].clip;
    btn("cutStep").classList.toggle("active", split);
    btn("cutStep").textContent = split ? "已单独剪辑" : "单独剪辑";
    select("stepPlay").value = s.rounds?.kind || (s.hold ? "loop" : "once");
    select("stepPlay").disabled = sleep && [1, 3].includes(this.index);
    select("stepPlay").options[0].disabled = sleep && [0, 2].includes(this.index);
    field("stepHold").value = s.hold ? String(s.hold) : "";
    field("stepHold").disabled = !s.hold;
    const cycles = s.rounds?.kind === "cycles";
    byId("holdLabel").textContent = s.rounds ? (cycles ? "最少轮数" : "最短（秒）") : "目标时长（秒）";
    byId("maxLabel").hidden = !s.rounds;
    byId("maxText").textContent = cycles ? "最多轮数" : "最长（秒）";
    field("stepMax").value = s.rounds ? String(s.rounds.max) : "";
    const sec = durationOf(this.nodes[this.index].edit),
      [lo, hi] = cycleRange(s, sec);
    byId("periodNote").textContent =
      "一轮 " +
      sec.toFixed(2) +
      " s · " +
      lo +
      (hi === lo ? "" : "–" + hi) +
      " 轮 · " +
      (lo * sec).toFixed(2) +
      (hi === lo ? "" : "–" + (hi * sec).toFixed(2)) +
      " s";
    this.place();
    field("stepSpeed").value = String(s.speed);
    field("stepFade").value = String(s.fade ?? "");
    field("newJump").checked = !!s.newJump;
    byId("joinHint").hidden = byId("jumpSplit").hidden = s.motion !== "jump";
    select("stepMotion").value = s.motion;
    select("stepMotion").disabled = sleep;
    const jumpOption = select("stepMotion").querySelector<HTMLOptionElement>('option[value="jump"]');
    const gif = this.nodes[this.index].clip.startsWith("gif:");
    if (jumpOption) jumpOption.disabled = gif;
    select("stepEye").disabled = select("stepAngle").disabled = gif;
    select("stepAngle").value = String(s.angle);
    select("stepEye").value = String(s.eye);
  }
  mark(index: number, progress: number) {
    const current = this.player.cue?.card ?? this.path[index];
    for (const b of byId("sceneTrack").querySelectorAll<HTMLButtonElement>(".battery button")) {
      const id = Number(b.parentElement!.dataset.node);
      const active =
        id === current ||
        id === this.player.cue?.waitCard ||
        (!this.draft.steps[current]?.ref && id === this.player.cue?.voiceIndex);
      b.classList.toggle("playing", active);
      if (active) b.style.setProperty("--played", progress * 100 + "%");
    }
  }
}
