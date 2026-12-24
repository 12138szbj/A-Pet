import * as THREE from "three";

// Two view-space rows per bone, including the bind transforms. glTF uses
// normalized weights. Keep exact skinning for every vertex, even the tail tips.
// Morph targets and unusual buffers fall back to Three's general implementation.
const matrices = new WeakMap<THREE.SkinnedMesh, Float64Array>();
const transform = new THREE.Matrix4(),
  pre = new THREE.Matrix4();
function buffer(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  return "data" in a ? [a.data.stride, a.offset] : [a.itemSize, 0];
}
export function projectSkin(mesh: THREE.SkinnedMesh, cos: number, sin: number, bounds: number[]) {
  const { position: p, skinWeight: w, skinIndex: j } = mesh.geometry.attributes;
  if (
    !mesh.isSkinnedMesh ||
    mesh.morphTargetInfluences?.length ||
    !p ||
    !j ||
    !w ||
    p.normalized ||
    j.normalized ||
    p.itemSize !== 3 ||
    w.itemSize !== 4 ||
    j.itemSize !== 4
  )
    return false;
  const weightScale = !w.normalized
    ? 1
    : w.array instanceof Uint8Array
      ? 1 / 255
      : w.array instanceof Uint16Array
        ? 1 / 65535
        : 0;
  if (!weightScale) return false;
  const s = mesh.skeleton;
  let a = matrices.get(mesh);
  if (!a || a.length !== s.bones.length * 8) {
    a = new Float64Array(s.bones.length * 8);
    matrices.set(mesh, a);
  }
  pre.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  for (let k = 0; k < s.bones.length; k++) {
    const m = transform
      .multiplyMatrices(pre, s.bones[k].matrixWorld)
      .multiply(s.boneInverses[k])
      .multiply(mesh.bindMatrix).elements;
    for (let i = 0; i < 4; i++) {
      a[8 * k + i] = m[4 * i];
      a[8 * k + 4 + i] = m[4 * i + 1] * cos - m[4 * i + 2] * sin;
    }
  }
  const positions = p.array,
    weights = w.array,
    indices = j.array;
  let [l, r, b, t] = bounds;
  const [ps, po] = buffer(p),
    [ws, wo] = buffer(w),
    [js, jo] = buffer(j);
  for (let i = po, q = wo, d = jo, h = 0; h < p.count; h++, i += ps, q += ws, d += js) {
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    let u = 0,
      v = 0;
    for (let k = q; k < q + 4; k++) {
      const w = weights[k] * weightScale;
      if (!w) continue;
      const n = indices[d + k - q] * 8;
      u += w * (x * a[n] + y * a[n + 1] + z * a[n + 2] + a[n + 3]);
      v += w * (x * a[n + 4] + y * a[n + 5] + z * a[n + 6] + a[n + 7]);
    }
    if (u < l) l = u;
    if (u > r) r = u;
    if (v < b) b = v;
    if (v > t) t = v;
  }
  bounds[0] = l;
  bounds[1] = r;
  bounds[2] = b;
  bounds[3] = t;
  return true;
}
