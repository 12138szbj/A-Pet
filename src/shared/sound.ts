import type { Player } from "./player";
import type { PetFormManifest, PetRuntimeConfig } from "./types";
import { durationOf } from "./tempo";

type Recipe = { pair?: string; source: string };
export function mapping(id: string, cfg: PetRuntimeConfig, f: PetFormManifest): Recipe {
  const clip = cfg.slices.find((s) => s.id === id)?.clip ?? id;
  const pick = cfg.sound.overrides[id] ?? cfg.sound.overrides[clip];
  if (pick === "off") return { source: "静音" };
  const has = (k: string) => Object.hasOwn(f.audio.voice, k) || Object.hasOwn(f.audio.sfx, k);
  if (pick && has(pick)) return { pair: pick, source: "指定清单录音" };
  if (has(clip)) return { pair: clip, source: "同名清单录音" };
  const original = clip.replace(/^(Ar|FlyBoss|Fly)(?=[A-Z])/, "");
  if (has(original)) return { pair: original, source: "同角色同动作录音" };
  return { source: "清单无同名录音 · 静音" };
}
export function describe(r: Recipe) {
  return [r.source, r.pair].filter(Boolean).join(" · ");
}
export class PetSounds {
  private lifetime = new AbortController();
  dispose() {
    this.lifetime.abort();
    clearTimeout(this.example);
    this.stop();
    this.buffers.clear();
    void this.context?.close().catch(() => {});
  }
  private context?: AudioContext;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private playing = new Set<{
    node: AudioBufferSourceNode;
    gain: GainNode;
    channel: "voice" | "effects";
  }>();
  private serial = 0;
  private cycle = -1;
  private stopped = true;
  private selected = "";
  private demo = false;
  private example?: number;
  constructor(
    private player: Player,
    private form: () => PetFormManifest,
    private desktop: boolean,
  ) {
    const unlock = () => {
      if (!player.config().sound.enabled || !window.AudioContext) return;
      const ctx = (this.context ??= new AudioContext());
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", unlock, { capture: true, signal: this.lifetime.signal });
    window.addEventListener("keydown", unlock, { capture: true, signal: this.lifetime.signal });
    window.addEventListener("pagehide", () => this.stop(), { signal: this.lifetime.signal });
  }
  private level(channel: "voice" | "effects") {
    const s = this.player.config().sound;
    return s.enabled && !(this.desktop && this.player.config().quietMode)
      ? Math.min(1, Math.max(0, s[channel] / 100)) * Math.min(1, Math.max(0, s.master / 100))
      : 0;
  }
  volume() {
    if (!this.level("voice") && !this.level("effects")) this.stop();
    for (const a of this.playing)
      a.gain.gain.setTargetAtTime(this.level(a.channel), a.gain.context.currentTime, 0.015);
  }
  stop() {
    clearTimeout(this.example);
    ++this.serial;
    this.stopped = true;
    for (const { node, gain } of this.playing) {
      const t = gain.context.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, 0.006);
      node.stop(t + 0.03);
    }
    this.playing.clear();
    document.body.dataset.sound = "off";
  }
  begin() {
    this.stop();
    this.cycle = -1;
  }
  setDialog(open: boolean) {
    this.stop();
    this.demo = open;
    clearTimeout(this.example);
  }
  sample(id: string) {
    this.stop();
    const cfg = this.player.config(),
      recipe = mapping(id, cfg, this.form());
    this.fire(recipe, Math.max(0.2, this.player.duration(id)), 0, 1, true);
    clearTimeout(this.example);
    this.example = window.setTimeout(() => this.stop(), 11000);
  }
  tick() {
    const p = this.player,
      cue = p.cue,
      cfg = p.config();
    if (this.demo) return;
    if (
      !cue ||
      p.waiting ||
      p.elapsed >= cue.seconds - 1e-6 ||
      p.engine.getCustomModelLabel() ||
      !(this.level("voice") || this.level("effects"))
    ) {
      if (!this.stopped) this.stop();
      return;
    }
    const period = Math.max(0.01, p.jumping && isFinite(cue.seconds) ? cue.seconds : durationOf(cue.edit)),
      cycle = Math.floor(p.elapsed / period);
    const key = cfg.formId + "/" + cue.clip;
    if (!this.stopped && this.cycle === cycle && key === this.selected) return;
    this.cycle = cycle;
    const newClip = this.selected !== key;
    this.selected = key;
    const r = mapping(cue.clip, cfg, this.form());
    // Never chant a long vocal sample on every short skill loop.
    if (cycle > 0 && r.pair && cycle % Math.ceil(2.5 / period) !== 0 && !newClip && !this.stopped) return;
    this.stop();
    this.stopped = false;
    this.fire(
      r,
      period,
      p.elapsed - cycle * period,
      Math.min(2, Math.max(0.55, (cue.edit.outTime - cue.edit.inTime) / period)),
      false,
    );
  }
  private fire(r: Recipe, length: number, elapsed: number, rate: number, example: boolean) {
    if (!window.AudioContext || !r.pair) return;
    const ctx = (this.context ??= new AudioContext());
    if (ctx.state !== "running") {
      document.body.dataset.sound = "locked";
      this.stopped = true;
      return;
    }
    const f = this.form(),
      token = this.serial,
      started = ctx.currentTime;
    // Fire's Show and Relax contain loud battle Foley. During gentle contact keep
    // the actor's own voice, with a short release, and never pitch-shift it.
    const gentle =
      !example &&
      !this.player.config().sound.overrides[this.player.cue.clip] &&
      f.id.startsWith("Fir_") &&
      ["Happy", "Show", "Relax"].includes(r.pair) &&
      this.player.cue.contact;
    const schedule = async (channel: "voice" | "effects", asset: string | undefined, at = 0) => {
      if (!asset || (gentle && channel === "effects")) return;
      const pitch = channel === "voice" ? 1 : rate;
      const id = "/packs/" + encodeURIComponent(this.player.config().packId) + "/" + asset;
      try {
        if (!this.buffers.has(id)) {
          while (this.buffers.size >= 8) this.buffers.delete(this.buffers.keys().next().value!);
          this.buffers.set(
            id,
            fetch(id)
              .then((x) => {
                if (!x.ok) throw Error("音频缺失 " + id);
                return x.arrayBuffer();
              })
              .then((b) => ctx.decodeAudioData(b)),
          );
        }
        const b = await this.buffers.get(id)!;
        if (token !== this.serial) return;
        const now = ctx.currentTime,
          when = started + at - elapsed,
          offset = Math.max(0, now - when) * pitch;
        if (offset >= b.duration) return;
        const gain = ctx.createGain(),
          node = ctx.createBufferSource(),
          entry = { node, gain, channel };
        node.buffer = b;
        node.playbackRate.value = pitch;
        gain.gain.value = this.level(channel) * (gentle ? 0.66 : 1);
        if (gentle) {
          const end = started + Math.min(b.duration, length) - elapsed;
          if (end <= now + 0.015) return;
          gain.gain.setValueAtTime(gain.gain.value, Math.max(now, end - 0.14));
          gain.gain.linearRampToValueAtTime(0, end);
        }
        node.connect(gain);
        gain.connect(ctx.destination);
        this.playing.add(entry);
        node.onended = () => {
          this.playing.delete(entry);
          node.disconnect();
          gain.disconnect();
        };
        node.start(Math.max(now, when), offset);
        document.body.dataset.sound = r.pair || "off";
      } catch (err) {
        this.buffers.delete(id);
        if (token === this.serial) document.body.dataset.sound = "error";
        console.warn("音频加载失败", id, err);
      }
    };
    if (r.pair) {
      void schedule("voice", f.audio.voice[r.pair]);
      void schedule("effects", f.audio.sfx[r.pair]);
    }
    if (example && this.level("voice") + this.level("effects") === 0) this.stop();
  }
}
