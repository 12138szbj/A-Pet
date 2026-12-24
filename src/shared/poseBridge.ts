import { Object3D, Bone, Vector3, Quaternion } from "three";

type Pose = { bone: Object3D; p: Vector3; q: Quaternion };
const capture = (bone: Object3D): Pose => ({ bone, p: bone.position.clone(), q: bone.quaternion.clone() });
type Correction = { source: Pose; raw: Pose; keys: { dp: Vector3; dq: Quaternion }[] };

// Runtime-only keys in local joint space. Restore the untouched mixer sample
// before every evaluation. Three skips bindings whose input values haven't changed.
export class PoseBridge {
  private tracks: Correction[] = [];
  private time = 0;
  private duration = 0;
  private dp = new Vector3();
  private dq = new Quaternion();
  get stats() {
    return { joints: this.tracks.length, keys: this.tracks[0]?.keys.length ?? 0, duration: this.duration };
  }
  capture(root: Object3D) {
    const pose: Pose[] = [];
    root.traverse((b) => {
      if ((b as Bone).isBone) pose.push(capture(b));
    });
    return pose;
  }
  restore() {
    for (const { raw } of this.tracks) {
      raw.bone.position.copy(raw.p);
      raw.bone.quaternion.copy(raw.q);
    }
  }
  reset() {
    this.restore();
    this.tracks = [];
    this.time = this.duration = 0;
  }
  build(pose: Pose[], limit: number) {
    let distance = 0;
    for (const source of pose) {
      const raw = capture(source.bone);
      const angle = source.q.angleTo(raw.q),
        length = source.p.distanceTo(raw.p);
      if (angle < 0.001 && length < 0.0001) continue;
      distance = Math.max(distance, angle, length * 5);
      this.tracks.push({ source, raw, keys: [] });
    }
    this.duration = limit * Math.min(1, 0.52 + distance * 0.38);
    const segments = Math.max(3, Math.ceil(this.duration * 60));
    for (const { source, raw, keys } of this.tracks) {
      const d = source.p.clone().sub(raw.p);
      const r = source.q.clone().multiply(raw.q.clone().invert()).normalize();
      for (let i = 0; i <= segments; i++) {
        const t = i / segments,
          k = 1 - t * t * t * (10 + t * (-15 + 6 * t));
        keys.push({ dp: d.clone().multiplyScalar(k), dq: new Quaternion().slerp(r, k) });
      }
    }
    this.apply(0);
  }
  apply(dt: number) {
    if (!this.tracks.length) return;
    this.time += dt;
    if (this.time >= this.duration) {
      this.tracks = [];
      return;
    }
    for (const { raw, keys } of this.tracks) {
      const b = raw.bone;
      raw.p.copy(b.position);
      raw.q.copy(b.quaternion);
      const f = (this.time / this.duration) * (keys.length - 1),
        i = Math.min(keys.length - 2, Math.floor(f));
      b.position.add(this.dp.lerpVectors(keys[i].dp, keys[i + 1].dp, f - i));
      b.quaternion.premultiply(this.dq.slerpQuaternions(keys[i].dq, keys[i + 1].dq, f - i)).normalize();
    }
  }
}
