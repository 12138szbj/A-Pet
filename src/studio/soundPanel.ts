import { describe, mapping, PetSounds } from "../shared/sound";
import type { Player } from "../shared/player";
import type { PetFormManifest } from "../shared/types";
export function soundPanel(
  p: Player,
  form: () => PetFormManifest,
  changed: () => void,
  notify: (msg: string) => void,
) {
  const audio = new PetSounds(p, form, false);
  const get = (id: string) => document.getElementById(id)!;
  const dlg = get("soundDialog") as HTMLDialogElement,
    active = get("soundEnabled") as HTMLInputElement;
  const clip = get("soundClip") as HTMLSelectElement,
    choice = get("soundMapping") as HTMLSelectElement;
  const state = get("soundState");
  const sync = () => {
    const cfg = p.config();
    choice.value = cfg.sound.overrides[clip.value] || "";
    get("soundNote").textContent = describe(mapping(clip.value, cfg, form()));
    state.textContent = active.checked ? "调整会写入草稿，点击「同步到桌宠」应用。" : "动作声音已静音";
  };
  get("soundOpen").onclick = () => {
    if (!p.cue || p.engine.getCustomModelLabel()) return notify("请先载入内置角色。");
    audio.setDialog(true);
    const cfg = p.config();
    active.checked = cfg.sound.enabled;
    const ids = [...p.engine.getClipNames(), ...cfg.slices.map((s) => s.id), ...cfg.gifs.map((s) => s.id)];
    clip.replaceChildren(...ids.map((id) => new Option(p.name(id), id)));
    clip.value = ids.includes(p.cue.clip) ? p.cue.clip : ids[0];
    choice.replaceChildren(
      new Option("自动匹配 / 继承原动作", ""),
      new Option("此动作静音", "off"),
      ...Object.keys(form().audio.voice).map((id) => new Option("清单录音 · " + id, id)),
    );
    for (const k of ["master", "voice", "effects"] as const) {
      const id = k === "effects" ? "fx" : k,
        slider = get(id + "Level") as HTMLInputElement;
      slider.value = String(cfg.sound[k]);
      get(id + "Val").textContent = slider.value + "%";
      slider.oninput = () => {
        cfg.sound[k] = +slider.value;
        get(id + "Val").textContent = slider.value + "%";
        audio.volume();
        changed();
      };
    }
    sync();
    dlg.showModal();
  };
  active.onchange = () => {
    p.config().sound.enabled = active.checked;
    audio.volume();
    sync();
    changed();
  };
  choice.onchange = () => {
    const edits = p.config().sound.overrides;
    if (choice.value) edits[clip.value] = choice.value;
    else delete edits[clip.value];
    audio.stop();
    sync();
    changed();
  };
  clip.onchange = () => {
    audio.stop();
    sync();
  };
  get("testSound").onclick = () => {
    audio.sample(clip.value);
    const r = mapping(clip.value, p.config(), form());
    state.textContent = !active.checked
      ? "请先启用动作声音"
      : r.pair
        ? "正在试听 · " + describe(r)
        : describe(r);
  };
  get("soundClose").onclick = () => dlg.close();
  dlg.onclose = () => audio.setDialog(false);
  return audio;
}
