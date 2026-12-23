import * as THREE from "three";

// The supplied rig has a full airborne landing inside CallOut and a sitting
// interval inside Show. Sample tracks, including quaternion interpolation,
// without mutating the source takes. Only the two wolf rigs use these names.
export function desktopClips(clips: Map<string, THREE.AnimationClip>, root: THREE.Object3D) {
  const idle = clips.get("Idle"),
    fall = clips.get("JumpFall"),
    call = clips.get("CallOut"),
    show = clips.get("Show");
  if (!idle || !fall || !call || !show) return;
  const sad = clips.get("Sad") ?? idle;
  const resample = (
    name: string,
    duration: number,
    take: THREE.AnimationClip,
    phase: (time: number, bone: string) => number,
    overlay?: (name: string) => THREE.KeyframeTrack | undefined,
  ) => {
    const frames = Math.round(duration * 30);
    const tracks = take.tracks.map((src) => {
      const t = overlay?.(src.name) ?? src,
        interp = t.createInterpolant();
      const track = t.clone(),
        stride = t.getValueSize();
      track.times = new Float32Array(frames + 1);
      track.values = new Float32Array((frames + 1) * stride);
      for (let i = 0; i <= frames; i++) {
        const u = i / frames;
        track.times[i] = u * duration;
        track.values.set(
          interp.evaluate(phase(u, t.name) * (t === src ? take.duration : sad.duration)),
          i * stride,
        );
      }
      return track;
    });
    clips.set(name, new THREE.AnimationClip(name, duration, tracks));
  };
  // Begin at foot contact. Gravity has already played the descent.
  resample("Landing", 1.32, call, (t) => 0.42 + 0.58 * t);
  const tail = /^Bone0(?:0[1-7]|1[01])\./;
  const base = new Map(sad.tracks.map((t) => [t.name, t]));
  resample(
    "DragHold",
    2.63,
    fall,
    (t, bone) =>
      tail.test(bone) ? 0.45 - 0.19 * Math.cos(t * 2 * Math.PI) : 0.46 - 0.28 * Math.cos(t * 2 * Math.PI),
    (name) => (tail.test(name) ? base.get(name) : undefined),
  );
  // Slow the seated section and ease back to the standing pose.
  resample("AskPat", 4.24, show, (t) =>
    t < 0.14
      ? (t * 0.24) / 0.14
      : t < 0.82
        ? 0.24 + ((t - 0.14) * 0.48) / 0.68
        : 0.72 + ((t - 0.82) * 0.28) / 0.18,
  );

  // Several tail and head curves drift by a few degrees at the export seam.
  // Distribute only the residual over the final fifth, keeping the original stroke.
  for (const name of ["SwimIdle", "Swim", "SwimSlow", "RideSwim"]) {
    for (const t of clips.get(name)?.tracks ?? []) {
      const size = t.getValueSize(),
        v = t.values,
        n = t.times.length - 1;
      if (n < 2) continue;
      const correction = new THREE.Quaternion(),
        sample = new THREE.Quaternion();
      if (size === 4)
        correction
          .fromArray(v)
          .multiply(sample.fromArray(v, n * size).invert())
          .normalize();
      for (let i = Math.ceil(n * 0.8); i <= n; i++) {
        const u = (i / n - 0.8) / 0.2,
          b = u * u * (3 - 2 * u);
        if (size === 4)
          sample
            .identity()
            .slerp(correction, b)
            .multiply(new THREE.Quaternion().fromArray(v, i * size))
            .normalize()
            .toArray(v, i * size);
        else for (let j = 0; j < size; j++) v[i * size + j] += b * (v[j] - v[n * size + j]);
      }
    }
  }
  // Swim and SwimIdle are now real takes. JumpFall supplies the in-air pose.
  // The player moves the whole actor through space, leaving the support plane fixed.
  resample("Jump", 1.12, fall, (u) => 0.09 + 0.78 * u);
  const stance = new Map(idle.tracks.map((t) => [t.name, t]));
  const q = new THREE.Quaternion(),
    rest = new THREE.Quaternion();
  for (const tr of clips.get("Jump")!.tracks) {
    const basis = stance.get(tr.name);
    if (!basis) continue;
    const stride = tr.getValueSize();
    for (let i = 0; i < tr.times.length; i++) {
      const u = i / (tr.times.length - 1),
        offset = i * stride;
      const t = Math.min(1, u / 0.16, (1 - u) / 0.16),
        mix = t * t * (3 - 2 * t);
      if (stride === 4)
        rest
          .fromArray(basis.values)
          .slerp(q.fromArray(tr.values, offset), mix)
          .normalize()
          .toArray(tr.values, offset);
      else
        for (let j = 0; j < stride; j++)
          tr.values[offset + j] = THREE.MathUtils.lerp(basis.values[j], tr.values[offset + j], mix);
      if (tr.name === "Bip001.position")
        tr.values[offset + 1] -=
          0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.min(u, 1 - u) / 0.18)), 2);
    }
  }
}
