import { referenceProblem } from "./actions";
import { problem } from "./graph";
import { prepareConfig } from "./actions";
import {
  DEFAULT_RUNTIME_CONFIG,
  type PetRuntimeConfig as Profile,
  type PetFormManifest as Form,
} from "./types";

export const family = (form: string) =>
  form.startsWith("Dem_") ? "wolf" : form.startsWith("Fir_") ? "fire" : form;
export const actors = (c: Profile) => c.roster.running ?? [family(c.formId), ...c.roster.visible];
export const profileFor = (c: Profile, key: string) =>
  family(c.formId) === key ? c : c.roster.profiles[key];
export const archiveKey = "archived-fire";
export function normalizeRoster(c: Profile) {
  const r = c.roster,
    active = family(c.formId);
  if (!["economy", "balanced", "smooth"].includes(r.quality || "balanced")) delete r.quality;
  if (r.fruitKey !== undefined && !/^[A-Z]?$/.test(r.fruitKey)) r.fruitKey = "F";
  const oldVisible = r.visible || [];
  const normalized: Record<string, Profile> = {};
  const entries = Object.entries(r.profiles);
  for (const [key, p] of entries.sort(
    ([a], [b]) => Number(oldVisible.includes(b)) - Number(oldVisible.includes(a)),
  )) {
    if (!p || !p.formId) throw Error("伙伴档案损坏");
    const dest = family(key);
    if (dest === "fire" && (active === dest || normalized[dest])) {
      if (normalized[archiveKey]) throw Error("火神档案重复");
      normalized[archiveKey] = p;
    } else normalized[dest] = prepareConfig(p);
    Reflect.deleteProperty(p, "sparkles");
  }
  r.profiles = normalized;
  r.visible = [];
  r.running ??= [...new Set([active, ...oldVisible.map(family)])];
  return c;
}
export function populate(c: Profile, forms: Form[]) {
  normalizeRoster(c);
  for (const form of forms) join(c, form, false);
  return c;
}
export function swapFire(c: Profile) {
  const old = c.roster.profiles[archiveKey];
  if (!old) return c;
  c.roster.profiles[archiveKey] = personal(profileFor(c, "fire"));
  if (family(c.formId) === "fire") return { ...old, roster: c.roster };
  c.roster.profiles.fire = old;
  return c;
}
export const emptyRoster = () => ({ visible: [] as string[], profiles: {} as Record<string, Profile> });
export const personal = (c: Profile): Profile => structuredClone({ ...c, roster: emptyRoster() });
export const clipSet = (f: Form) =>
  new Set([
    ...f.animations.allClips.map((c) => c.name),
    ...Object.keys(f.adapt || {}),
    ...(family(f.id) === "wolf" ? ["Jump", "AskPat", "DragHold", "Landing"] : []),
  ]);
// A family owns its rig, imported modules and edits. The roster is only stored at the root.
export function join(current: Profile, form: Form, inherit: boolean) {
  const key = family(form.id),
    profiles = current.roster.profiles;
  if (key === family(current.formId) || profiles[key]) return;
  const c = inherit
    ? personal(current)
    : prepareConfig({ ...structuredClone(DEFAULT_RUNTIME_CONFIG), formId: form.id }, true);
  c.formId = form.id;
  c.variantId = form.variants[0].id;
  c.nickname = "";
  const available = clipSet(form);
  for (const g of c.gifs) available.add(g.id);
  c.modules = [];
  c.slices = c.slices.filter((s) => available.has(s.clip));
  for (const s of c.slices) available.add(s.id);
  for (const s of Object.values(c.scenes))
    for (const n of s.steps) {
      if (!n.source.startsWith("@") && !available.has(n.source)) {
        n.label = (n.label || n.source) + " · 缺失转待机";
        n.source = "Idle";
        delete n.cut;
      }
    }
  for (const [slot, src] of Object.entries(c.slotOverrides))
    if (!available.has(src)) delete c.slotOverrides[slot];
  for (const f of Object.values(c.game.feedback)) if (!available.has(f.reaction)) f.reaction = "Idle";
  for (const map of [c.sound.overrides, c.clipEdits])
    for (const name of Object.keys(map)) if (!available.has(name)) delete map[name];
  profiles[key] = c;
}
export function promote(c: Profile, key: string) {
  const { profiles } = c.roster,
    previous = family(c.formId),
    target = profiles[key];
  if (!target || previous === key) return c;
  profiles[previous] = personal(c);
  delete profiles[key];
  return { ...target, roster: c.roster };
}
export function mergeQuickChanges(draft: Profile, old: Profile, live: Profile) {
  const read = (p: Profile, k: string) => (family(p.formId) === k ? p : p.roster.profiles[k]);
  for (const k of [family(draft.formId), ...Object.keys(draft.roster.profiles)]) {
    const dst = read(draft, k),
      a = read(old, k),
      b = read(live, k);
    if (!a || !b) continue;
    for (const key of ["outlineEnabled", "pinchMode", "wander", "formId", "variantId"] as const)
      if (dst[key] === a[key]) Object.assign(dst, { [key]: b[key] });
  }
}

export function archivedIssue(c: Profile, forms: Form[]) {
  const key = c.roster.fruitKey ?? "F";
  if (key)
    for (const profile of [c, ...Object.values(c.roster.profiles)])
      for (const scene of Object.values(profile.scenes)) {
        const g = scene.gesture;
        if (
          scene.enabled &&
          g?.kind === "key" &&
          g.code === "Key" + key &&
          ["Ctrl", "Alt"].every((v) => g.mods.includes(v)) &&
          !g.mods.includes("Shift")
        )
          return "可可果与情景快捷键冲突，请在交互游戏中换键";
      }
  for (const profile of Object.values(c.roster.profiles)) {
    const f = forms.find((t) => t.id === profile.formId);
    if (!f) return "缺少伙伴模型 " + profile.formId;
    const tag = (profile.nickname || f.name) + " · ";
    const names = clipSet(f);
    for (const ref of [...profile.gifs, ...profile.slices, ...profile.modules]) names.add(ref.id);
    for (const [id, g] of Object.entries(profile.scenes)) {
      const issue = problem(g);
      if (issue) return tag + (g.title || id) + " · " + issue;
      for (const n of g.steps)
        if (!n.source.startsWith("@") && !names.has(n.source)) return tag + "缺少 " + n.source;
    }
    const err = referenceProblem(profile);
    if (err) return tag + err;
  }
  return "";
}
