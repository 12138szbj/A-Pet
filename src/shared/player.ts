import { sequence } from "./actions";
import type { GateMemory } from "./graph";
import type { PetFormManifest } from "./types";
import { timeAt } from "./tempo";
import { durationOf, elapsedAt, rateAt } from "./tempo";
import { clamp, expression, Heading, RAD, speedFor, type Cue } from "./actions";
import { GifLayer, loadGif } from "./gif";
import type { Pet3DEngine } from "./petEngine";
import type { PetRuntimeConfig } from "./types";

export class Player {
  readonly gif: GifLayer;
  readonly heading: Heading;
  cue!: Cue;
  index = 0;
  elapsed = 0;
  paused = false;
  loading = false;
  eye = -1;
  private steps: Cue[] = [];
  private serial = 0;
  private finished = false;
  onStep = (_cue: Cue, _index: number) => {};
  onEnd = () => {};
  onError = (_message: string) => {};
  constructor(
    readonly engine: Pet3DEngine,
    readonly config: () => PetRuntimeConfig,
  ) {
    this.heading = new Heading(config().viewAngle);
    this.gif = new GifLayer(engine.renderer.domElement.parentElement!);
  }
  original = (id: string) =>
    this.engine.getCustomModelLabel() ? id : (this.config().slices.find((s) => s.id === id)?.clip ?? id);
  duration = (name: string) =>
    this.config().gifs.find((g) => g.id === name)?.duration ??
    this.engine.getClipDuration(this.original(name));
  name = (source: string) =>
    this.config().slices.find((s) => s.id === source)?.label ??
    this.config().gifs.find((g) => g.id === source)?.label ??
    this.config().modules.find((m) => m.id === source)?.label ??
    source;
  get time() {
    return this.gif.active ? this.gif.time : this.engine.getPlaybackInfo().time;
  }
  get angle() {
    return this.cue?.angle >= 0 ? this.cue.angle : this.config().viewAngle;
  }
  get progress() {
    return this.cue ? clamp(this.elapsed / this.cue.seconds, 0, 1) : 0;
  }
  get waiting() {
    return this.paused || this.loading || this.finished;
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused && this.finished) this.play(this.steps);
    this.engine.setPaused(paused);
  }
  play(steps: Cue[], index = 0) {
    if (!steps.length) return;
    this.steps = this.attachWaits(steps);
    this.begin(index);
  }
  // Arm a response at the start of its actual predecessor, after branch selection.
  private attachWaits(input: Cue[]) {
    const result: Cue[] = [];
    for (const src of input) {
      const c = { ...src, edit: { ...src.edit } };
      const prev = result.at(-1);
      if (c.block && c.wait && prev && !prev.block) {
        prev.block = c.block;
        prev.wait = c.wait;
        prev.waitCard = c.card;
        prev.seconds = c.wait.seconds;
        prev.nested = c.nested;
        prev.edit.loop = prev.edit.loop || prev.seconds > durationOf(prev.edit);
      } else {
        if (c.motion === "project" || c.motion === "cursor") c.edit.loop = true;
        if (c.block && c.wait) c.seconds = c.wait.seconds;
        result.push(c);
      }
    }
    return result;
  }
  resolve(ok: boolean, form: PetFormManifest, memory: GateMemory) {
    const c = this.cue;
    if (!c?.block || !c.wait || this.finished) return false;
    const tail = sequence(this.config(), c.block.id, form, this.duration, memory, {
      node: c.block.index,
      outcome: ok ? 0 : 1,
      exact: true,
    });
    if (c.nested)
      for (const v of tail) {
        v.card = c.card;
        v.nested = true;
      }
    this.steps.splice(this.index + 1, 0, ...this.attachWaits(tail));
    this.elapsed = c.seconds = 0;
    delete c.block;
    delete c.wait;
    delete c.waitCard;
    this.setPaused(false);
    this.update(0);
    return true;
  }
  get lastStep() {
    return this.index === this.steps.length - 1;
  }
  private begin(index: number) {
    const previous = this.cue;
    const phase = previous ? (this.elapsed / durationOf(previous.edit)) % 1 : 0;
    const token = ++this.serial;
    const cue = (this.cue = this.steps[index]);
    this.index = index;
    this.elapsed = 0;
    this.paused = false;
    this.finished = false;
    this.engine.setPaused(false);
    if (this.linked(index) || this.linked(index + 1)) {
      // The generated wolf jump has anticipation and recovery at its ends.
      // Keep these only at the outer edges of the flight. Preserve the real duration.
      const edit = cue.edit,
        len = this.duration(cue.clip);
      if (
        cue.clip === "Jump" &&
        this.config().formId.startsWith("Dem_") &&
        !edit.keys?.length &&
        !edit.reverse &&
        edit.inTime === 0 &&
        Math.abs(edit.outTime - len) < 0.001
      ) {
        if (this.linked(index)) edit.inTime = len * 0.18;
        if (this.linked(index + 1)) edit.outTime = len * 0.82;
        edit.speed *= (edit.outTime - edit.inTime) / len;
      }
    }
    const asset = this.config().gifs.find((g) => g.id === cue.clip);
    this.loading = !!asset;
    const canvas = this.engine.renderer.domElement;
    if (asset) {
      loadGif(asset)
        .then((strip) => {
          if (token !== this.serial) return;
          this.gif.play(asset, strip, cue.edit);
          canvas.style.opacity = "0";
          this.loading = false;
        })
        .catch((err) => {
          if (token !== this.serial) return;
          this.loading = false;
          this.gif.hide();
          canvas.style.opacity = "1";
          this.engine.playClip("Idle", { loop: true, forceRestart: true });
          this.onError("无法播放 " + asset.label + "，已回退待机。" + String(err));
        });
    } else {
      const wasGif = this.gif.active;
      this.gif.hide();
      canvas.style.opacity = "1";
      const fadeSec = wasGif ? 0 : Math.min(cue.fade ?? this.config().crossFadeSec, cue.seconds * 0.45);
      const carry = cue.carryPhase && !wasGif && previous;
      this.engine.playClip(this.original(cue.clip), {
        ...cue.edit,
        fadeSec: carry ? Math.max(0.22, fadeSec) : fadeSec,
        forceRestart: !carry,
      });
      if (carry) {
        this.elapsed = phase * durationOf(cue.edit);
        this.engine.seekTime(timeAt(this.elapsed, cue.edit), true);
      }
    }
    this.onStep(cue, index);
  }
  seek(seconds: number) {
    if (!this.cue || this.loading) return;
    this.finished = false;
    const edit = this.cue.edit;
    this.elapsed = clamp(elapsedAt(seconds, edit), 0, this.cue.seconds);
    if (this.gif.active) {
      this.gif.time = seconds;
      this.gif.draw(0);
    } else this.engine.seekTime(seconds);
  }
  get jumping() {
    return this.cue?.motion === "jump" && !this.gif.active;
  }
  private linked(i: number) {
    const a = this.steps[i - 1],
      b = this.steps[i];
    return (
      a?.motion === "jump" &&
      b?.motion === "jump" &&
      !b.newJump &&
      Number.isFinite(a.seconds + b.seconds) &&
      !a.block &&
      !a.clip.startsWith("gif:") &&
      !b.clip.startsWith("gif:")
    );
  }
  get continuingJump() {
    return this.linked(this.index);
  }
  get tallFlight() {
    let start = this.index;
    while (this.linked(start)) start--;
    do {
      if (["CallOut", "Hit2", "Hit3", "FlyStart"].includes(this.original(this.steps[start].clip)))
        return true;
    } while (this.linked(++start));
    return false;
  }
  get jumpProgress() {
    if (!this.jumping) return 0;
    const c = this.cue,
      period = durationOf(c.edit);
    let total = Number.isFinite(c.seconds) ? c.seconds : period,
      time = Number.isFinite(c.seconds) ? this.elapsed : this.elapsed % period;
    let first = this.index,
      last = first;
    while (this.linked(first)) {
      const d = this.steps[--first].seconds;
      time += d;
      total += d;
    }
    while (this.linked(last + 1)) total += this.steps[++last].seconds;
    const pad = (i: number) =>
      this.original(this.steps[i].clip) === "Jump" ? Math.min(total, this.steps[i].seconds) * 0.1 : 0;
    return clamp((time - pad(first)) / Math.max(0.001, total - pad(first) - pad(last)), 0, 1);
  }
  get jumpLift() {
    const p = this.jumpProgress;
    return 4 * p * (1 - p) * this.config().physics.jumpHeight;
  }
  distance(dt: number, scale: number) {
    if (!this.cue || this.waiting) return 0;
    const h = this.heading;
    return (
      Math.min(dt, Math.max(0, this.cue.seconds - this.elapsed)) *
      h.dir *
      speedFor(this.cue.motion, scale, rateAt(this.time, this.cue.edit), this.config().physics) *
      h.travelFactor(this.angle)
    );
  }
  update(dt: number, stage = true, offset = 0) {
    const delta = this.advance(dt);
    this.draw(dt, delta, stage, offset);
  }
  // Compute the pose and the displacement against the very same timeline tick.
  advance(dt: number) {
    if (!this.cue) return dt;
    if (!this.waiting && !this.cue.block && this.elapsed >= this.cue.seconds - 1e-6) {
      // Distance was evaluated for the previous cue. Start a new cue at IN.
      dt = 0;
      if (this.index + 1 < this.steps.length) this.begin(this.index + 1);
      else {
        this.finished = true;
        this.engine.setPaused(true);
        this.onEnd();
      }
    }
    const delta = this.waiting ? 0 : Math.min(dt, Math.max(0, this.cue.seconds - this.elapsed));
    this.elapsed += delta;
    if (!this.engine.pinch.active) this.heading.advance(dt, this.angle);
    return delta;
  }
  draw(dt: number, delta: number, stage: boolean, offset: number) {
    const engine = this.engine;
    if (!this.cue) {
      engine.update(dt);
      return;
    }
    engine.getPivot().rotation.y = stage ? this.heading.yaw * RAD : 0;
    engine.getPivot().position.x = offset;
    if (this.gif.active) {
      this.gif.draw(delta);
      return;
    }
    const cue = this.cue;
    this.eye = expression(
      this.original(cue.clip),
      cue.slot,
      Number.isFinite(cue.seconds)
        ? this.progress
        : clamp(
            (cue.edit.reverse ? cue.edit.outTime - this.time : this.time - cue.edit.inTime) /
              (cue.edit.outTime - cue.edit.inTime),
            0,
            1,
          ),
      this.config().eyeExpression,
      this.engine.pinch.eye ?? cue.eye,
    );
    engine.setManualEyeExpression(this.eye);
    engine.update(this.paused || this.finished ? dt : delta);
  }
}
