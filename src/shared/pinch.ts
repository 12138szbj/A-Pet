import * as T from "three";
import type { PetRuntimeConfig, Region, Feedback } from "./types";
type Game = PetRuntimeConfig["game"];
type Affected = {
  a: T.BufferAttribute | T.InterleavedBufferAttribute;
  indices: number[];
  base: number[];
  tangents: number[];
  u: number[];
  v: number[];
};

export function classify(b: T.Bone | undefined, form = ""): Region {
  const fire = form.startsWith("Fir_"),
    dragon = form.startsWith("Gho_");
  for (let p: T.Object3D | null = b ?? null; p; p = p.parent) {
    const name = p.name;
    if (dragon && /_Wings_/.test(name)) return "wings";
    if (fire && /^Bone/.test(name)) {
      if (/^Bone(028|029|032|033|035|030|003|027|017|014|016|019|060)$/.test(name)) return "wings";
      if (/^Bone(001|010|011|009|013|052|055|057|059)$/.test(name)) return "tail";
      // Accessory bones inherit from their actual forearm or head parent.
      continue;
    }
    if (/tail/i.test(name) || (!dragon && !fire && /^Bone0(0[1-7]|1[01])$/.test(name))) return "tail";
    if (dragon && /xiahe|Mouse/.test(name)) return "head";
    if (/Head/.test(name)) return "head";
    if (/-HorseLink|-Thigh|-Calf|-Foot|-Hand|-Forearm|-UpperArm|-Toe|-Finger/.test(name)) return "paws";
    if (/Neck|Spine1|Clavicle/.test(name)) return "chest";
  }
  return "body";
}
export function partAt(hit: T.Intersection): Region {
  const mesh = hit.object as T.SkinnedMesh;
  if (!mesh.isSkinnedMesh || !hit.face) return "body";
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const votes = new Map<Region, number>();
  const f = hit.face;
  const tri = [f.a, f.b, f.c],
    pts = tri.map((i) => mesh.getVertexPosition(i, new T.Vector3()).applyMatrix4(mesh.matrixWorld));
  const bary = T.Triangle.getBarycoord(hit.point, pts[0], pts[1], pts[2], new T.Vector3())?.toArray() || [
    1, 1, 1,
  ];
  tri.forEach((i, j) => {
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k) * bary[j];
      if (w <= 0) continue;
      const id = classify(mesh.skeleton.bones[skinIndex.getComponent(i, k)], mesh.userData.petForm);
      votes.set(id, (votes.get(id) || 0) + w);
    }
  });
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "body";
}

// Freeze playback during a grab. For every vertex in a soft 3D radius,
// invert its current linear skinning transform once. This lets a pointer
// drag along the camera plane, also on a rotated or mirrored character.
// The buffers exist only in RAM. The outline shares the same geometry.
export class SoftGrab {
  private buffers: Affected[] = [];
  private amount = new T.Vector2();
  private velocity = new T.Vector2();
  private target = new T.Vector2();
  private limit = 0;
  private squeeze = 0;
  private follow = 0;
  private trail = new T.Vector2();
  private trailV = new T.Vector2();
  private radius = 0.23;
  private pixels = 1;
  private bounce = 0;
  private age = 0;
  private pressed = false;
  region?: Region;
  eye?: number;
  get active() {
    return !!this.buffers.length;
  }
  begin(hit: T.Intersection, objects: T.Object3D[], camera: T.Camera, viewHeight: number, game: Game) {
    this.reset();
    const distance = Math.abs(hit.point.clone().applyMatrix4(camera.matrixWorldInverse).z);
    this.pixels =
      (viewHeight * camera.projectionMatrix.elements[5]) /
      2 /
      (camera instanceof T.PerspectiveCamera ? distance : 1);
    const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const target = partAt(hit);
    const articulated = /^(Fir_|Gho_)/.test(hit.object.userData.petForm);
    const radius = (this.radius =
      (game.radius / 100) *
      (articulated && target === "wings" ? 1.16 : articulated && target === "tail" ? 0.76 : 1));
    this.follow = game.follow / 100;
    this.squeeze = game.squeeze / 100;
    this.limit = Math.min(game.stretch / 100, radius * 0.85);
    this.bounce = game.bounce;
    const scratch = new T.Vector3(),
      world = new T.Vector3(),
      axis = new T.Vector3(),
      m = new T.Matrix3();
    const used = new Set<T.BufferGeometry>();
    for (const obj of objects) {
      const mesh = obj as T.SkinnedMesh;
      if (!mesh.isMesh || used.has(mesh.geometry)) continue;
      used.add(mesh.geometry);
      const a = mesh.geometry.attributes.position;
      const joints =
        articulated && mesh.isSkinnedMesh
          ? mesh.skeleton.bones.map((b) => classify(b, mesh.userData.petForm))
          : null;
      const buf: Affected = { a, indices: [], base: [], tangents: [], u: [], v: [] };
      for (let i = 0; i < a.count; i++) {
        mesh.getVertexPosition(i, world).applyMatrix4(mesh.matrixWorld);
        const dir = world.clone().sub(hit.point);
        const d = dir.length() / radius;
        if (d >= 1.95) continue;
        const onContact =
          obj === hit.object && hit.face && (i === hit.face.a || i === hit.face.b || i === hit.face.c);
        const core = onContact ? 0 : Math.max(0, (d - 0.13) / 0.87);
        const local = Math.max(0, 1 - core * core) ** 2;
        const spill = Math.max(0, 1 - (d / 1.95) ** 2) ** 2 * (1 - local);
        // r=1 at contact. Neighbourhood motion lags the point being dragged.
        let r = 1;
        if (joints && !onContact) {
          const { skinIndex, skinWeight } = mesh.geometry.attributes;
          let matching = 0;
          for (let j = 0; j < 4; j++)
            if (joints[skinIndex.getComponent(i, j)] === target) matching += skinWeight.getComponent(i, j);
          r = 0.16 + 0.84 * Math.min(1, matching);
        }
        scratch.fromBufferAttribute(a, i);
        // Skinning is affine in position. Its columns are the images of the unit axes.
        for (let j = 0; j < 3; j++) {
          axis.copy(scratch);
          axis.setComponent(j, axis.getComponent(j) + 1);
          if (mesh.isSkinnedMesh) mesh.applyBoneTransform(i, axis);
          axis.applyMatrix4(mesh.matrixWorld).sub(world);
          axis.toArray(m.elements, j * 3);
        }
        if (Math.abs(m.determinant()) < 1e-12) continue;
        m.invert();
        buf.tangents.push(dir.dot(right), dir.dot(up), local, spill);
        buf.indices.push(i);
        buf.base.push(scratch.x, scratch.y, scratch.z);
        axis.copy(right).applyMatrix3(m).multiplyScalar(r);
        buf.u.push(axis.x, axis.y, axis.z);
        axis.copy(up).applyMatrix3(m).multiplyScalar(r);
        buf.v.push(axis.x, axis.y, axis.z);
      }
      if (buf.indices.length) this.buffers.push(buf);
    }
    if (!this.active) return;
    this.region = target;
    this.eye = game.feedback[this.region].eye;
    this.pressed = true;
    return this.region;
  }
  move(x: number, y: number) {
    if (!this.pressed) return;
    this.target.set(x, -y).divideScalar(this.pixels);
    const d = this.target.length();
    if (d > 0) this.target.multiplyScalar((this.limit * Math.tanh(d / this.limit)) / d);
  }
  release() {
    this.pressed = false;
    this.target.set(0, 0);
    this.age = 0;
  }
  reset() {
    this.amount.set(0, 0);
    this.trail.set(0, 0);
    this.trailV.set(0, 0);
    this.paint();
    this.buffers = [];
    this.age = 0;
    this.region = undefined;
    this.eye = undefined;
    this.pressed = false;
    this.target.set(0, 0);
    this.velocity.set(0, 0);
  }
  private paint() {
    const { x, y } = this.amount;
    const length = this.amount.length(),
      nx = x / (length || 1),
      ny = y / (length || 1);
    for (const { a, indices, base, u, v, tangents: t } of this.buffers) {
      for (let n = 0, j = 0; n < indices.length; n++, j += 3) {
        const [px, py, local, spill] = [t[n * 4], t[n * 4 + 1], t[n * 4 + 2], t[n * 4 + 3]];
        // Cross-section narrows in the direction perpendicular to the pull.
        const pressure =
          (py * nx - px * ny) *
          this.squeeze *
          Math.min(1, length / this.radius) *
          local *
          Math.min(1, (1 - local) * 4);
        const dx = x * local + ny * pressure + this.trail.x * spill * this.follow;
        const dy = y * local - nx * pressure + this.trail.y * spill * this.follow;
        a.setXYZ(
          indices[n],
          base[j] + dx * u[j] + dy * v[j],
          base[j + 1] + dx * u[j + 1] + dy * v[j + 1],
          base[j + 2] + dx * u[j + 2] + dy * v[j + 2],
        );
      }
      a.needsUpdate = true;
    }
  }
  tick(dt: number) {
    if (!this.active) return;
    this.age += dt;
    if (!this.pressed && this.age >= this.bounce / 1000) {
      this.reset();
      return;
    }
    const omega = this.pressed ? 45 : 10000 / this.bounce;
    // Small substeps keep the spring stable on a slow GPU.
    const n = Math.max(1, Math.ceil((omega * dt) / 0.23)),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      this.velocity.multiplyScalar(1 - (this.pressed ? 1.68 : 0.89) * omega * h);
      this.velocity
        .addScaledVector(this.target, omega * omega * h)
        .addScaledVector(this.amount, -omega * omega * h);
      this.amount.addScaledVector(this.velocity, h).clampLength(0, this.limit);
      const w = this.pressed ? 21 : omega * 0.86;
      this.trailV
        .multiplyScalar(1 - 1.12 * w * h)
        .addScaledVector(this.amount, w * w * h)
        .addScaledVector(this.trail, -w * w * h);
      this.trail.addScaledVector(this.trailV, h).clampLength(0, this.limit);
    }
    this.paint();
  }
}
