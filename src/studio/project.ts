import { saveHome, readHome, checkHome, type HomeData } from "./today";
import { prepareConfig } from "../shared/actions";
import { family, clipSet, normalizeRoster, archiveKey } from "../shared/companions";
import { fetchManifest } from "../shared/storage";
import { example, triggers, referenceProblem, type Trigger } from "../shared/actions";
import { type PetRuntimeConfig, DEFAULT_RUNTIME_CONFIG } from "../shared/types";
import { fileStore, decode } from "../shared/gif";
import { readLayers, storeClip, type Candidate } from "../shared/motions";
import { problem } from "../shared/graph";
import { saveDraft } from "../shared/storage";
const undo = "petv2.project.recovery.v9",
  shortcuts = "petv2.studio.shortcuts.v1",
  theme = "petv2.studio.theme";
const format = "petv2.project/3";
type Snapshot = { home: HomeData; config: PetRuntimeConfig; keys: string | null; theme: string };
function snapshot(current: PetRuntimeConfig): Snapshot {
  return {
    home: readHome(),
    config: structuredClone(current),
    keys: localStorage.getItem(shortcuts),
    theme: document.documentElement.dataset.theme || "dark",
  };
}
function restore(data: Snapshot) {
  saveHome(data.home);
  saveDraft(data.config);
  if (data.keys === null) localStorage.removeItem(shortcuts);
  else localStorage.setItem(shortcuts, data.keys);
  localStorage.setItem(theme, data.theme);
  sessionStorage.setItem("apet.open", "editor");
  location.reload();
}
async function encode(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
async function archive(current: PetRuntimeConfig) {
  const saved = snapshot(current),
    c = saved.config;

  const files: Record<string, string> = {},
    motions: Record<string, unknown> = {};
  for (const c of [saved.config, ...Object.values(saved.config.roster.profiles)]) {
    for (const key of Object.keys(triggers) as Trigger[])
      if (!c.behavior.hidden.includes(key)) c.scenes[key] ??= example(key, c);
    for (const g of c.gifs) {
      const k = g.fileId || g.id;
      files[k] ??= await encode(await fileStore(k));
    }
    for (const m of c.modules)
      if (!m.layer) {
        const clip = await storeClip(m.id);
        motions[m.id] = {
          seconds: clip.seconds,
          joints: clip.joints!.map((j) => ({ ...j, times: [...j.times], values: [...j.values] })),
        };
      }
  }
  return new Blob([JSON.stringify({ format, ...saved, files, motions })], {
    type: "application/octet-stream",
  });
}
function check(ok: unknown, msg = "方案格式或数据错误") {
  if (!ok) throw Error(msg);
}
function shape(base: any, v: any) {
  if (Array.isArray(base)) {
    check(Array.isArray(v));
    return;
  }
  if (typeof base === "object" && base !== null) {
    check(v !== null && typeof v === "object" && !Array.isArray(v));
    for (const [k, defaultValue] of Object.entries(base)) shape(defaultValue, v[k]);
  } else check(typeof v === typeof base);
}
function checkedClip(m: any, label: string, bones: Set<string>): Candidate {
  check(
    m?.seconds >= 0.1 &&
      m.seconds <= 120 &&
      Number.isFinite(m.seconds) &&
      Array.isArray(m.joints) &&
      m.joints.length,
    "方案缺少旋转动作 " + label,
  );
  const seen = new Set<string>();
  for (const j of m.joints) {
    check(
      bones.has(j.joint) && j.joint !== "Root" && !j.joint.startsWith("locator_") && !seen.has(j.joint),
      "骨骼不兼容 " + j.joint,
    );
    seen.add(j.joint);
    check(
      Array.isArray(j.times) &&
        j.times.length > 0 &&
        Array.isArray(j.values) &&
        j.values.length === j.times.length * 4 &&
        j.values.every(Number.isFinite),
    );
    for (const [i, t] of j.times.entries()) {
      check(
        Number.isFinite(t) &&
          t >= 0 &&
          t <= m.seconds &&
          (!i || t > j.times[i - 1]) &&
          Math.abs(Math.hypot(...j.values.slice(i * 4, i * 4 + 4)) - 1) <= 0.015,
        "旋转帧异常",
      );
    }
    j.times = new Float32Array(j.times);
    j.values = new Float32Array(j.values);
  }
  return { seconds: m.seconds, joints: m.joints, label };
}
// Validate before any writes. Allocate separate storage keys for imported binary data
// so a failed import and the recovery snapshot never share a mutable file.
async function inspect(file: File, bones: Set<string>, bases: string[], forms: string[]) {
  const data = JSON.parse(await file.text(), (k, v) => {
    check(
      !["__proto__", "constructor", "prototype"].includes(k) &&
        !(typeof v === "number" && !Number.isFinite(v)),
    );
    return v;
  });
  check(
    data?.format === format || data?.format === "petv2.project/2" || data?.format === "petv2.project/1",
    "请选择由工作室导出的 .petv2 方案",
  );
  const home = checkHome(data.home || readHome());
  const root = normalizeRoster(prepareConfig(data.config)),
    { visible, profiles } = root.roster;
  const catalog = await fetchManifest();
  const active = root.roster.running;
  check(
    Array.isArray(active) &&
      new Set(active).size === active.length &&
      active.every((k) => k !== archiveKey && (k === family(root.formId) || Object.hasOwn(profiles, k))),
    "启动伙伴列表无效",
  );
  const rigs = await (await fetch("/packs/demon-wolf/rigs.json")).json();
  check(
    Array.isArray(visible) &&
      new Set(visible).size === visible.length &&
      visible.every((k) => Object.hasOwn(profiles, k)),
    "同屏清单无效",
  );
  for (const [key, p] of Object.entries(profiles)) {
    check(
      key !== family(root.formId) &&
        (key === family(p.formId) || (key === archiveKey && family(p.formId) === "fire")) &&
        !p.roster.visible.length &&
        !Object.keys(p.roster.profiles).length,
      "伙伴档案重复或嵌套",
    );
    prepareConfig(p);
  }
  check(
    data.keys === null ||
      (typeof data.keys === "string" &&
        Object.values(JSON.parse(data.keys)).every((k) => typeof k === "string")),
  );
  check(["light", "dark"].includes(data.theme));
  const media = new Map<string, { id: string; blob: Blob }>(),
    motions = new Map<string, Candidate>(),
    rename = new Map<string, string>();
  for (const c of [root, ...Object.values(profiles)]) {
    shape(DEFAULT_RUNTIME_CONFIG, c);
    check(c.packId === "demon-wolf" && forms.includes(c.formId), "角色形态不兼容");
    const form = catalog.forms.find((f) => f.id === c.formId)!;
    check(
      form.variants.some((v) => v.id === c.variantId) &&
        c.care.min >= 0.1 &&
        c.care.max >= c.care.min &&
        c.care.max <= 1440,
    );
    bones = new Set<string>(form.bones || rigs[form.id]);
    bases = [...clipSet(form)];
    check(c.petPixelHeight > 0 && c.sound.master >= 0 && c.sound.master <= 100);
    const ids = new Set<string>();
    for (const g of c.gifs) {
      check(g.id.startsWith("gif:") && !ids.has(g.id) && typeof g.label === "string");
      ids.add(g.id);
      const k = g.fileId || g.id;
      if (!media.has(k)) {
        check(typeof data.files?.[k] === "string", "缺少 GIF " + g.label);
        const raw = atob(data.files[k]),
          bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const blob = new Blob([bytes], { type: "image/gif" }),
          strip = await decode(blob);
        check(
          Math.abs(strip.duration - g.duration) < 0.01 && strip.starts.length === g.starts.length,
          "GIF 元数据不匹配",
        );
        media.set(k, { id: "gif:" + crypto.randomUUID(), blob });
      }
      g.fileId = media.get(k)!.id;
    }
    for (const m of c.modules) {
      check(m.id.startsWith("motion:") && !ids.has(m.id) && typeof m.label === "string");
      ids.add(m.id);
      if (m.layer)
        readLayers(
          JSON.stringify({ format: "petmotion/1", actions: [{ ...m.layer, label: m.label }] }),
          bones,
          bases,
        );
      else {
        const id = rename.get(m.id) ?? "motion:" + crypto.randomUUID();
        motions.set(id, checkedClip(structuredClone(data.motions?.[m.id]), m.label, bones));
        rename.set(m.id, id);
      }
    }
    for (const s of c.slices) {
      check(!ids.has(s.id) && typeof s.label === "string" && typeof s.clip === "string" && s.base);
      ids.add(s.id);
    }
    const known = (key: string) =>
      typeof key === "string" && (key.startsWith("@") || ids.has(key) || bases.includes(key));
    for (const s of c.slices) check(known(s.clip), "缺少选段原动作 " + s.clip);
    for (const [id, s] of Object.entries(c.scenes)) {
      check(Array.isArray(s.steps) && typeof s.enabled === "boolean");
      for (const n of s.steps) {
        check(
          known(n.source) &&
            typeof n.line === "string" &&
            Number.isFinite(n.speed) &&
            n.speed > 0 &&
            Number.isFinite(n.hold),
          "请检查 " + id + " 中的 " + n.source,
        );
        if (n.fade !== undefined) check(Number.isFinite(n.fade) && n.fade >= 0 && n.fade <= 1.5);
        if (n.wait) check(n.wait.seconds > 0 && Number.isFinite(n.wait.seconds));
      }
      if (s.graph)
        check(
          s.graph.pos &&
            Array.isArray(s.graph.edges) &&
            s.graph.edges.every((e) => Number.isInteger(e.from) && Number.isInteger(e.to)),
        );
      const issue = problem(s);
      if (issue) throw Error(id + " · " + issue);
    }
    const err = referenceProblem(c);
    if (err) throw Error(err);

    // Repair references and map keys, keeping even dialogue that happens to look like an ID intact.
    for (const m of c.modules) m.id = rename.get(m.id) || m.id;
    for (const map of [c.slotOverrides, c.sound.overrides, c.clipEdits]) {
      for (const [k, v] of Object.entries(map)) {
        if (rename.has(k)) {
          (map as any)[rename.get(k)!] = v;
          delete map[k];
        }
        if (typeof v === "string" && rename.has(v)) (map as any)[rename.get(k) || k] = rename.get(v);
      }
    }
  }
  const c = root,
    refs = new Set(["id", "source", "clip", "reaction"]);
  const config = JSON.parse(JSON.stringify(root), (k, v) =>
    refs.has(k) && rename.has(v) ? rename.get(v) : v,
  );
  return {
    info:
      1 +
      Object.keys(profiles).length +
      " 份伙伴档案 · 当前角色 " +
      Object.keys(c.scenes).length +
      " 个情景 · " +
      c.slices.length +
      " 个选段 · " +
      c.gifs.length +
      " 个 GIF · " +
      c.modules.length +
      " 个模块。导入后请检查快捷键、定时和屏幕设置。",
    async commit(old: Snapshot) {
      localStorage.setItem(undo, JSON.stringify(old));
      for (const item of media.values()) await fileStore(item.id, item.blob);
      for (const [id, clip] of motions) await storeClip(id, clip);
      restore({ config, home, keys: data.keys, theme: data.theme });
    },
  };
}
export function installProject(
  current: () => PetRuntimeConfig,
  engine: { getBoneNames(): string[]; getClipNames(): string[]; getCustomModelLabel(): string | null },
  forms: () => string[],
  validate: () => string,
) {
  const btn = (id: string) => document.getElementById(id) as HTMLButtonElement;
  const dialog = document.getElementById("projectDialog") as HTMLDialogElement,
    file = document.getElementById("projectFile") as HTMLInputElement;
  const note = btn("projectNote"),
    apply = btn("importProject"),
    recover = btn("recoverProject");
  let pending: Awaited<ReturnType<typeof inspect>> | undefined;
  async function run(fn: () => Promise<void>) {
    const controls = [apply, recover, btn("pickProject"), btn("exportProject"), btn("projectClose")];
    controls.forEach((b) => (b.disabled = true));
    note.textContent = "正在核对方案和素材…";
    try {
      await fn();
    } catch (e) {
      note.textContent = "未完成 · " + String(e);
    } finally {
      controls.forEach((b) => (b.disabled = false));
      apply.disabled = !pending;
      recover.disabled = !localStorage.getItem(undo);
    }
  }
  btn("projectOpen").onclick = () => {
    note.textContent = "导出全部伙伴、首页配色、城市和个人日程。分享前请检查隐私。外部 GLB 临时预览不保存。";
    apply.disabled = true;
    pending = undefined;
    recover.disabled = !localStorage.getItem(undo);
    dialog.showModal();
  };
  btn("projectClose").onclick = () => dialog.close();
  btn("pickProject").onclick = () => {
    file.value = "";
    file.click();
  };
  file.onchange = () =>
    run(async () => {
      pending = undefined;
      if (!file.files?.length) return;
      if (engine.getCustomModelLabel()) throw Error("请先恢复内置角色");
      pending = await inspect(file.files[0], new Set(engine.getBoneNames()), engine.getClipNames(), forms());
      note.textContent = pending.info;
    });
  apply.onclick = () => run(async () => pending?.commit(snapshot(current())));
  recover.onclick = () => run(async () => restore(JSON.parse(localStorage.getItem(undo)!)));
  btn("exportProject").onclick = () =>
    run(async () => {
      if (engine.getCustomModelLabel()) throw Error("请先恢复内置角色");
      const err = validate();
      if (err) throw Error(err);
      const blob = await archive(current());
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "A-Pet-" + new Date().toISOString().replace(/[:.]/g, "-") + ".petv2";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      note.textContent = "已请求下载 " + a.download + " · " + (blob.size / 1024).toFixed(1) + " KB";
    });
  for (const v of ["light", "dark"]) {
    const b = btn(v === "light" ? "themeLight" : "themeDark");
    b.addEventListener("click", () => localStorage.setItem(theme, v));
  }
  if (localStorage.getItem(theme) === "light") btn("themeLight").click();
}
