import * as THREE from "three";

// Local conversions for the supplied exports. The embedded GLB stays untouched.
export function resolveRig(clips: THREE.AnimationClip[], id: string) {
  if (!/^(Fir_XiaoHuoMiao3|Gho_MingLong3)/.test(id)) return;
  const base = clips.find((c) => c.name === "Pos_LookBase");
  if (!base) return;
  const pose = new Map(base.tracks.map((t) => [t.name, t.values]));
  // The Suits export has animated translations in set space even on thighs,
  // fingers and wing links. Keep local bone lengths from this form's own idle.
  const rest = new Map(clips.find((c) => c.name === "World_Idle")?.tracks.map((t) => [t.name, t.values]));
  const dragon = id.startsWith("Gho_");
  const v = new THREE.Quaternion(),
    ref = new THREE.Quaternion();
  for (const clip of clips) {
    // Pose assets hold component deltas, including a zero translation on the hips.
    const delta = /^Pos_Look(Down|Up|Left|Right|Base_Add)$/.test(clip.name);
    const cinema = /^(Suits105_|JQ11_)/.test(clip.name);
    const hips = clip.tracks.find((t) => t.name === "Bip001.position");
    // Flight attacks, ground combat and cutscenes place the same hips on
    // different world planes. The desktop owns travel. Remove endpoint
    // displacement, then bound the local sway rather than clamping world Z.
    const span = hips?.times.at(-1) || 1;
    const firstHip = hips?.values.slice(0, 3),
      lastHip = hips?.values.slice(-3);
    for (const track of clip.tracks) {
      const a = track.values,
        b = pose.get(track.name);
      if (
        !dragon &&
        /^Suits105_/.test(clip.name) &&
        track.name.endsWith(".position") &&
        track.name !== "Root.position"
      ) {
        const home = rest.get(track.name) ?? b;
        if (home) {
          const hip = track.name === "Bip001.position";
          const first = a.slice(0, 3);
          for (let i = 0; i < a.length; i++) {
            const axis = i % 3,
              span = axis === 1 ? 0.18 : 0.09;
            a[i] = home[axis] + (hip ? span * Math.tanh((a[i] - first[axis]) / span) : 0);
          }
          continue;
        }
      }
      if (delta && b) {
        if (track.name.endsWith(".position")) {
          for (let i = 0; i < a.length; i++) a[i] += b[i % 3];
        } else if (track.name.endsWith(".quaternion")) {
          ref.fromArray(b).normalize();
          for (let i = 0; i < a.length; i += 4) v.fromArray(a, i).multiply(ref).normalize().toArray(a, i);
        }
      }
      if (track.name === "Root.quaternion" && (cinema || dragon)) {
        for (let i = 0; i < a.length; i += 4) v.identity().toArray(a, i);
      }
      if (track.name === "Root.position") {
        // The platform owns locomotion, including the 6.82m launch on FlyStart.
        a.fill(0);
      }
      if (track.name === "Bip001.position") {
        const y0 = pose.get(track.name)?.[1] ?? 1;
        for (let i = 0; i < a.length; i += 3) {
          if (dragon) {
            const f = hips!.times[i / 3] / span;
            const anchor = (k: number) =>
              (firstHip![k] + (delta ? (b?.[k] ?? 0) : 0)) * (1 - f) +
              (lastHip![k] + (delta ? (b?.[k] ?? 0) : 0)) * f;
            const dx = a[i] - anchor(0),
              dz = a[i + 2] - anchor(2);
            a[i] = 0.048 * Math.tanh(dx / 0.16);
            a[i + 2] = 0.06 * Math.tanh(dz / 0.21);
            if (cinema) a[i + 1] = y0 + 0.25 * Math.tanh((a[i + 1] - y0) / 0.75);
            else if (a[i + 1] > 1.12) a[i + 1] = 1.12 + 0.34 * Math.tanh((a[i + 1] - 1.12) / 0.68);
          } else if (cinema) {
            // Cinematics are recorded in set coordinates, sometimes below -10m.
            a[i] = 0.13 * Math.tanh(a[i] / 0.6);
            a[i + 1] = y0 + 0.28 * Math.tanh((a[i + 1] - y0) / 0.75);
            a[i + 2] = 0.18 * Math.tanh(a[i + 2] / 0.6);
          } else if (clip.name === "World_Born") {
            a[i + 2] = 0.38 * Math.tanh(a[i + 2] / 0.38);
            a[i + 1] = y0 + 0.55 * Math.tanh((a[i + 1] - y0) / 0.55);
          }
        }
      }
      if (cinema && track.name === "Bip001.quaternion") {
        // Keep the acting in the spine and limbs. Remove the film camera's heading.
        ref.fromArray(pose.get(track.name)!).normalize();
        for (let i = 0; i < a.length; i += 4) {
          v.fromArray(a, i).normalize();
          const angle = v.angleTo(ref);
          if (angle > 0.46) v.slerp(ref, 1 - 0.46 / angle);
          v.toArray(a, i);
        }
      }
    }
  }
}

// Fx1 uses the painted diffuse atlas and needs the same lighting as the torso.
// Only Fx uses the separate fire ramp, modulated by its painted vertex mask.
export function flame(name: string, map: THREE.Texture | null) {
  const material = new THREE.MeshBasicMaterial({
    name,
    map,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute vec4 color; varying float tip;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n tip=color.r;");
    shader.fragmentShader =
      "varying float tip;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
    #include <map_fragment>
    float heat = smoothstep(0.0,1.0,tip);
    diffuseColor.rgb=mix(vec3(0.99,0.125,0.013),diffuseColor.rgb,0.24+0.76*heat);
    diffuseColor.a*=0.48+0.51*heat;
   `,
      );
  };
  return material;
}
