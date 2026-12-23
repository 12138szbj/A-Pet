import * as THREE from "three";

// A saved module never supplies executable code, textures, scene nodes or root motion.
export type MotionLayer = { base: string; seconds: number; rotations: Record<string, number[][]> };
export type MotionRef = { id: string; label: string; origin: string; layer?: MotionLayer };
type Joint = { joint: string; times: Float32Array; values: Float32Array; stepped: boolean };
export type Candidate = { label: string; layer?: MotionLayer; joints?: Joint[]; seconds: number };
const idFor = () => "motion:" + crypto.randomUUID();
const validTime = (v: number) => Number.isFinite(v) && v >= 0.1 && v <= 120;
const clean = (s: unknown) => (typeof s === "string" ? s.trim().slice(0, 64) : "");
export function readLayers(text: string, bones: Set<string>, bases: string[]): Candidate[] {
  const doc = JSON.parse(text);
  if (
    doc?.format !== "petmotion/1" ||
    !Array.isArray(doc.actions) ||
    !doc.actions.length ||
    doc.actions.length > 32
  )
    throw Error("需要 petmotion/1，包含 1 到 32 个动作");
  return doc.actions.map((a: any) => {
    const label = clean(a?.label),
      base = clean(a?.base),
      seconds = a?.seconds;
    if (!label || !bases.includes(base) || base.startsWith("motion:") || !validTime(seconds))
      throw Error("检查动作名、基础动作与时长 0.1 到 120 秒");
    const rotations: MotionLayer["rotations"] = {};
    const maps = Object.entries(a.rotations ?? {});
    if (!maps.length || maps.length > 32) throw Error("每个动作可覆盖 1 到 32 根骨骼");
    for (const [name, keys] of maps) {
      if (!bones.has(name) || name === "Root") throw Error("不兼容的骨骼 " + name);
      if (!Array.isArray(keys) || keys.length < 2 || keys.length > 180)
        throw Error("每根骨骼需要 2 到 180 帧");
      let last = -1;
      for (const k of keys) {
        if (
          !Array.isArray(k) ||
          k.length !== 4 ||
          !k.every(Number.isFinite) ||
          k[0] <= last ||
          k[0] < 0 ||
          k[0] > 1 ||
          k.slice(1).some((n) => Math.abs(n) > 180)
        )
          throw Error(name + " 请按时间递增填写 [进度, X, Y, Z]，角度限 ±180°");
        last = k[0];
      }
      rotations[name] = keys;
    }
    return { label, layer: { base, seconds, rotations }, seconds };
  });
}

// Read only float samplers from a self-contained GLB. Don't instantiate its scene or resolve URIs.
export function readRotations(buf: ArrayBuffer, bones: Set<string>): Candidate[] {
  const dv = new DataView(buf),
    u = (i: number) => dv.getUint32(i, true);
  if (
    buf.byteLength < 28 ||
    u(0) !== 0x46546c67 ||
    u(4) !== 2 ||
    u(8) !== buf.byteLength ||
    u(16) !== 0x4e4f534a
  )
    throw Error("需要 GLB 2.0");
  const start = 20 + u(12) + 8;
  if (start > buf.byteLength || u(start - 4) !== 0x004e4942 || start + u(start - 8) > buf.byteLength)
    throw Error("需要内嵌 BIN 的 GLB");
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, u(12))));
  if (
    doc.buffers?.length !== 1 ||
    doc.buffers[0].uri ||
    !doc.animations?.length ||
    doc.animations.length > 128
  )
    throw Error("请使用自带骨骼动作的单文件 GLB");
  let total = 0;
  function floats(index: number, n: number) {
    const a = doc.accessors[index],
      b = doc.bufferViews[a.bufferView],
      step = b.byteStride ?? 4 * n;
    const off = (b.byteOffset ?? 0) + (a.byteOffset ?? 0),
      end = off + (a.count - 1) * step + n * 4;
    if (
      a.componentType !== 5126 ||
      a.sparse ||
      a.type !== (n === 4 ? "VEC4" : "SCALAR") ||
      b.buffer !== 0 ||
      b.extensions ||
      !Number.isSafeInteger(step) ||
      step < 4 * n ||
      !Number.isSafeInteger(off) ||
      off < 0 ||
      !Number.isSafeInteger(a.count) ||
      a.count < 1 ||
      end > u(start - 8) ||
      end > (b.byteOffset ?? 0) + b.byteLength ||
      (total += a.count * n) > 10000000
    )
      throw Error("不支持的 GLB 曲线格式或数据过大");
    const data = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++)
      for (let j = 0; j < n; j++) {
        const v = dv.getFloat32(start + off + i * step + 4 * j, true);
        if (!Number.isFinite(v)) throw Error("曲线含无效数值");
        data[i * n + j] = v;
      }
    return data;
  }
  const available: Candidate[] = [];
  let rejected = "";
  for (const a of doc.animations) {
    const joints: Joint[] = [];
    const seen = new Set<string>();
    let seconds = 0,
      incompatible = "";
    for (const c of a.channels) {
      if (c.target.path !== "rotation") continue;
      const joint = doc.nodes[c.target.node]?.name;
      if (joint === "Root" || joint?.startsWith("locator_")) continue;
      if (!bones.has(joint) || seen.has(joint)) {
        incompatible = String(joint);
        break;
      }
      seen.add(joint);
      const sampler = a.samplers[c.sampler];
      if (!["STEP", "LINEAR"].includes(sampler.interpolation ?? "LINEAR")) {
        incompatible = "需要线性或阶梯插值";
        break;
      }
      const times = floats(sampler.input, 1),
        values = floats(sampler.output, 4);
      if (times.length * 4 !== values.length) throw Error("旋转采样长度不符");
      for (let i = 0; i < times.length; i++) {
        if (
          times[i] < 0 ||
          (i > 0 && times[i] <= times[i - 1]) ||
          Math.abs(Math.hypot(...values.subarray(i * 4, i * 4 + 4)) - 1) > 0.015
        )
          throw Error("旋转采样异常");
      }
      seconds = Math.max(seconds, times[times.length - 1]);
      joints.push({ joint, times, values, stepped: sampler.interpolation === "STEP" });
    }
    if (!incompatible && joints.length && validTime(seconds))
      available.push({ label: clean(a.name) || "外部动作 " + (available.length + 1), seconds, joints });
    else rejected = incompatible || "未找到有效旋转采样";
  }
  if (!available.length) throw Error("没有兼容的同骨架动作 · " + rejected);
  return available;
}
let conn: Promise<IDBDatabase> | undefined;
export async function storeClip(id: string, data?: Candidate): Promise<Candidate> {
  conn ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("petv2.motions", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("rotations");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  const db = await conn;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("rotations", data ? "readwrite" : "readonly"),
      dbStore = tx.objectStore("rotations");
    const op = data ? dbStore.put(data, id) : dbStore.get(id);
    tx.oncomplete = () =>
      op.result ? resolve(data ?? op.result) : reject(Error("本机缺少 GLB 动作，请重新导入"));
    tx.onabort = () => reject(tx.error);
  });
}
export async function saveMotion(item: Candidate, label: string, origin: string): Promise<MotionRef> {
  const id = idFor();
  if (item.joints) await storeClip(id, item);
  return { id, label, origin, layer: item.layer };
}

export async function buildMotion(
  ref: MotionRef,
  clips: Map<string, THREE.AnimationClip>,
  bones: Set<string>,
) {
  const a = ref.layer;
  if (!a) {
    const { joints, seconds } = await storeClip(ref.id);
    const tracks = joints!.map((j) => {
      if (!bones.has(j.joint)) throw Error("缺少骨骼 " + j.joint);
      return new THREE.QuaternionKeyframeTrack(
        j.joint + ".quaternion",
        j.times,
        j.values,
        j.stepped ? THREE.InterpolateDiscrete : THREE.InterpolateLinear,
      );
    });
    return new THREE.AnimationClip(ref.id, seconds, tracks);
  }
  const base = clips.get(a.base);
  if (!base || a.base.startsWith("motion:")) throw Error("缺少基础动作 " + a.base);
  const clip = base.clone();
  clip.name = ref.id;
  clip.duration = a.seconds;
  for (const track of clip.tracks) track.scale(a.seconds / base.duration);
  const q = new THREE.Quaternion(),
    tmp = new THREE.Quaternion(),
    r = Math.PI / 180;
  for (const [joint, keys] of Object.entries(a.rotations)) {
    if (!bones.has(joint)) throw Error("缺少骨骼 " + joint);
    const name = joint + ".quaternion";
    const idx = clip.tracks.findIndex((t) => t.name === name);
    if (idx < 0) throw Error(a.base + " 未包含 " + joint + " 旋转轨道");
    const old = clip.tracks[idx],
      src = (old as any).createInterpolant();
    const offsets = new THREE.QuaternionKeyframeTrack(
      name,
      keys.map((k) => k[0] * a.seconds),
      keys.flatMap((k) => tmp.setFromEuler(new THREE.Euler(k[1] * r, k[2] * r, k[3] * r)).toArray()),
    );
    const rot = (offsets as any).createInterpolant();
    const times = Array.from(new Set([...old.times, ...offsets.times])).sort((x, y) => x - y);
    clip.tracks[idx] = new THREE.QuaternionKeyframeTrack(
      name,
      times,
      times.flatMap((t) =>
        q
          .fromArray(src.evaluate(t))
          .multiply(tmp.fromArray(rot.evaluate(t)))
          .normalize()
          .toArray(),
      ),
    );
  }
  return clip;
}
