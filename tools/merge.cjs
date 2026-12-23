// node tools/merge.cjs <source GLB folder> <Alpha.5 pack directory> <destination pack> <audit.json>
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  THREE = require("three");
const [root, prior, base, log] = process.argv.slice(2);
if (!log || path.resolve(prior) === path.resolve(base) || path.resolve(root) === path.resolve(base))
  throw Error("Use an independent destination pack");
const manifest = JSON.parse(fs.readFileSync(prior + "/pet.manifest.json"));
function read(f) {
  const b = fs.readFileSync(f),
    n = b.readUInt32LE(12);
  return { m: JSON.parse(b.subarray(20, 20 + n)), bin: b.subarray(28 + n) };
}
const crypto = require("crypto"),
  hash = (b) => crypto.createHash("sha256").update(b).digest("hex");
function acc({ m, bin }, id) {
  const a = m.accessors[id],
    v = m.bufferViews[a.bufferView],
    n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type],
    Ctor = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
  if (v.byteStride && v.byteStride !== n * Ctor.BYTES_PER_ELEMENT) {
    let d = new Ctor(n * a.count);
    for (let p = 0; p < a.count; p++)
      d.set(
        new Ctor(
          bin.buffer,
          bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0) + p * v.byteStride,
          n,
        ),
        p * n,
      );
    return d;
  }
  return new Ctor(bin.buffer, bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), n * a.count);
}
const tracks = (g, a) =>
  Object.fromEntries(
    a.channels.map((c) => [
      g.m.nodes[c.target.node].name + "." + c.target.path,
      acc(g, a.samplers[c.sampler].output),
    ]),
  );
const files = fs.readdirSync(root).filter((v) => /\.glb$/i.test(v));
function input(label) {
  const list = files.filter((v) => v.includes(label));
  assert.equal(list.length, 1);
  return read(path.join(root, list[0]));
}
const src = input("恶魔狼_普通"),
  shiny = input("恶魔狼_异色"),
  priorModels = manifest.forms.map((f) => read(path.join(prior, f.model.glb)));
const report = {
  sources: files.map((f) => ({ file: f, sha256: hash(fs.readFileSync(path.join(root, f))) })),
  inputs: [],
  baseMatches: [],
  overlays: [],
  discarded: [],
  animations: [],
  forms: [],
};
function check(g) {
  const { m, bin } = g;
  assert.equal(m.asset.version, "2.0");
  assert.equal(m.buffers.length, 1);
  assert(!m.buffers[0].uri && m.buffers[0].byteLength <= bin.length);
  for (const v of m.bufferViews) assert((v.byteOffset || 0) + v.byteLength <= bin.length);
  const names = m.skins[0].joints.map((i) => m.nodes[i].name);
  assert.equal(new Set(names).size, 106);
  let verts = 0,
    tri = 0;
  for (const p of m.meshes[0].primitives) {
    const w = acc(g, p.attributes.WEIGHTS_0),
      v = acc(g, p.attributes.POSITION),
      js = acc(g, p.attributes.JOINTS_0),
      ind = acc(g, p.indices);
    assert(
      v.every(Number.isFinite) && ind.every((j) => j < v.length / 3) && js.every((j) => j < names.length),
    );
    const factor = w instanceof Uint8Array ? 255 : 1;
    for (let i = 0; i < w.length; i += 4)
      assert(Math.abs((w[i] + w[i + 1] + w[i + 2] + w[i + 3]) / factor - 1) < 0.005, "weights");
    tri += ind.length / 3;
    verts += v.length / 3;
  }
  const sig = new Map();
  for (const a of m.animations) {
    const seen = new Set(),
      keys = [];
    for (const ch of a.channels) {
      const sam = a.samplers[ch.sampler],
        k = m.nodes[ch.target.node].name + "." + ch.target.path,
        t = acc(g, sam.input),
        v = acc(g, sam.output);
      assert(
        !seen.has(k) &&
          t.length &&
          t.every((x, j) => Number.isFinite(x) && x >= 0 && (!j || x > t[j - 1])) &&
          v.every(Number.isFinite),
      );
      const q = ch.target.path === "rotation";
      assert.equal(v.length, (q ? 4 : 3) * t.length);
      if (q)
        for (let j = 0; j < v.length; j += 4)
          assert(Math.abs(Math.hypot(...v.subarray(j, j + 4)) - 1) < 0.002);
      seen.add(k);
      keys.push(k + ":" + hash(t) + ":" + hash(v));
    }
    assert(!sig.has(a.name));
    sig.set(a.name, hash(keys.sort().join("|")));
  }
  return { summary: { verts, tri, joints: names.length, actions: sig.size }, sig };
}
const checks = [src, shiny, ...priorModels].map(check);
report.inputs = checks.map((x) => x.summary);
assert.deepEqual(checks[0].sig, checks[1].sig);
assert.equal(checks[0].sig.size, 70);
for (let i = 0; i < src.m.meshes[0].primitives.length; i++) {
  const a = src.m.meshes[0].primitives[i],
    b = shiny.m.meshes[0].primitives[i];
  for (const k of Object.keys(a.attributes))
    assert.equal(hash(acc(src, a.attributes[k])), hash(acc(shiny, b.attributes[k])));
  assert.equal(hash(acc(src, a.indices)), hash(acc(shiny, b.indices)));
}
const jointMap = (g) => new Map(g.m.skins[0].joints.map((i) => [g.m.nodes[i].name, i]));
for (const dst of [shiny, ...priorModels]) {
  const joints = jointMap(dst);
  for (const [name, i] of jointMap(src)) {
    const a = src.m.nodes[i],
      b = dst.m.nodes[joints.get(name)];
    assert(b, name);
    assert.deepEqual(
      (a.children || []).map((j) => src.m.nodes[j].name).sort(),
      (b.children || []).map((j) => dst.m.nodes[j].name).sort(),
    );
    assert(
      (a.translation || [0, 0, 0]).every((x, j) => Math.abs(x - (b.translation || [0, 0, 0])[j]) < 0.0003),
    );
    assert(
      Math.abs((a.rotation || [0, 0, 0, 1]).reduce((s, v, j) => s + v * (b.rotation || [0, 0, 0, 1])[j], 0)) >
        0.9999,
    );
  }
}
const canonical = (raw) =>
  ({
    World_Swim_Idle: "SwimIdle",
    World_Swim_2: "Swim",
    World_Swim_1: "SwimSlow",
    Ride_Swim_2: "RideSwim",
    Fight_Attack_1_1: "Attack1Alt",
    Fight_Boss_Attack_1: "BossAttack1",
  })[raw] ||
  raw
    .replace(/^(World|Fight|Common|Pos)_/, "")
    .replaceAll("_", "")
    .replace("Hit1Add", "Hit1Additive")
    .replace("LookBaseAdd", "LookBaseDelta");
const library = [],
  used = new Map(),
  idle = tracks(
    src,
    src.m.animations.find((a) => a.name === "World_Idle"),
  );
for (const a of src.m.animations) {
  const id = canonical(a.name),
    sig = checks[0].sig.get(a.name);
  if (used.has(sig)) {
    report.discarded.push([a.name, "duplicate", used.get(sig)]);
    continue;
  }
  const delta = a.name.endsWith("_Add") || /^Pos_Look(Down|Left|Right|Up)$/.test(a.name);
  const samples = tracks(src, a);
  if (
    delta &&
    Object.entries(samples).every(([k, v]) =>
      v.every((x, j) => (k.endsWith(".rotation") && j % 4 === 3 ? Math.abs(x) === 1 : x === 0)),
    )
  ) {
    report.discarded.push([a.name, "identity delta"]);
    continue;
  }
  assert(!library.some((r) => r.id === id), id);
  used.set(sig, id);
  if (delta) report.overlays.push(id);
  const data = [];
  let seconds = 0;
  for (const ch of a.channels) {
    const sam = a.samplers[ch.sampler],
      bone = src.m.nodes[ch.target.node].name,
      prop = ch.target.path,
      k = bone + "." + prop;
    const t = acc(src, sam.input),
      v = samples[k].slice(),
      q = prop === "rotation",
      size = q ? 4 : 3;
    seconds = Math.max(seconds, t.at(-1));
    if (delta) {
      const ref = idle[k],
        rot = new THREE.Quaternion();
      for (let j = 0; j < v.length; j += size) {
        if (q) rot.fromArray(v, j).multiply(new THREE.Quaternion().fromArray(ref)).normalize().toArray(v, j);
        else for (let h = 0; h < 3; h++) v[j + h] += ref[h];
      }
    }
    const still = v.every((x, j) => Math.abs(x - v[j % size]) < 1e-7);
    data.push({
      bone,
      prop,
      t: still ? Float32Array.of(t[0], t.at(-1)) : t,
      v: still ? new Float32Array([...v.slice(0, size), ...v.slice(0, size)]) : v,
    });
  }
  report.animations.push({ id, source: a.name, seconds: +seconds.toFixed(6) });
  library.push({ id, seconds, data });
}
for (const a of priorModels[0].m.animations) {
  const m = library.find((v) => v.id === a.name);
  assert(m, a.name);
  const oldTime = acc(priorModels[0], a.samplers[0].input).at(-1);
  const oldDuration = Math.max(...a.samplers.map((s) => acc(priorModels[0], s.input).at(-1)));
  assert(Math.abs(oldDuration - m.seconds) < 0.04, a.name);
  report.baseMatches.push({ id: a.name, oldDuration, newDuration: m.seconds });
}
const outputs = [];
function assemble(g) {
  const m = structuredClone(g.m);
  m.animations = [];
  const joints = jointMap(g);
  const last = Math.max(
    m.skins[0].inverseBindMatrices,
    ...m.meshes[0].primitives.flatMap((p) => [p.indices, ...Object.values(p.attributes)]),
  );
  m.accessors.length = last + 1;
  const view = Math.max(...m.accessors.map((a) => a.bufferView));
  m.bufferViews.length = view + 1;
  const len = Math.max(...m.bufferViews.map((v) => (v.byteOffset || 0) + v.byteLength));
  let off = (len + 3) & ~3;
  const chunks = [g.bin.subarray(0, off)];
  const index = new Map();
  delete m.textures;
  delete m.images;
  delete m.samplers;
  for (const mat of m.materials) {
    delete mat.pbrMetallicRoughness.baseColorTexture;
    delete mat.normalTexture;
  }
  function add(values, type) {
    const key = type + hash(values);
    if (index.has(key)) return index.get(key);
    const bytes = Buffer.from(values.buffer, values.byteOffset, values.byteLength);
    const v = m.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: bytes.length }) - 1;
    off += bytes.length;
    chunks.push(bytes);
    const a = {
      bufferView: v,
      type,
      count: values.length / { VEC3: 3, VEC4: 4, SCALAR: 1 }[type],
      componentType: 5126,
    };
    if (type === "SCALAR") {
      a.min = [values[0]];
      a.max = [values.at(-1)];
    }
    const idx = m.accessors.push(a) - 1;
    index.set(key, idx);
    return idx;
  }
  for (const take of library) {
    const a = { name: take.id, channels: [], samplers: [] };
    for (const { bone, prop, t, v } of take.data) {
      const sampler =
        a.samplers.push({
          input: add(t, "SCALAR"),
          output: add(v, prop === "rotation" ? "VEC4" : "VEC3"),
          interpolation: "LINEAR",
        }) - 1;
      a.channels.push({ sampler, target: { node: joints.get(bone), path: prop } });
    }
    m.animations.push(a);
  }
  m.buffers = [{ byteLength: off }];
  const bin = Buffer.concat(chunks);
  assert.equal(bin.length, off);
  const verify = check({ m, bin });
  report.forms.push(verify.summary);
  const json = Buffer.from(JSON.stringify(m));
  const size = (json.length + 3) & ~3,
    header = Buffer.alloc(20),
    body = Buffer.alloc(size, 32),
    bh = Buffer.alloc(8);
  json.copy(body);
  [0x46546c67, 2, 28 + size + off, size, 0x4e4f534a].forEach((x, i) => header.writeUInt32LE(x, i * 4));
  bh.writeUInt32LE(off, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, body, bh, bin]);
}
for (const [i, f] of manifest.forms.entries()) {
  const model = assemble(i ? priorModels[i] : src);
  outputs.push([f.model.glb, model]);
  f.animations.allClips = library.map((a) => ({ name: a.id, durationMs: Math.round(a.seconds * 1000) }));
  Object.assign(f.animations.slots, {
    jump: "Jump",
    drag: "SwimIdle",
    swim: "Swim",
    land: "Landing",
    askPat: "AskPat",
  });
}
for (const g of [src, shiny])
  for (const im of g.m.images) {
    assert(/^T_Dem_EMoLang3_(001|101)_(By|Es)_D$/.test(im.name));
    const v = g.m.bufferViews[im.bufferView],
      png = g.bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
    assert.equal(png.readUInt32BE(0), 0x89504e47);
    const rel = "forms/" + manifest.forms[0].id + "/tex/" + im.name + ".png";
    const old = fs.readFileSync(path.join(prior, rel));
    assert.equal(old.subarray(16, 24).toString("hex"), png.subarray(16, 24).toString("hex"));
    outputs.push([rel, png]);
  }
outputs.push(["pet.manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n")]);
for (const [rel, b] of outputs) fs.writeFileSync(path.join(base, rel), b);
fs.writeFileSync(log, JSON.stringify(report, null, 2));
console.log(report.inputs, report.forms, report.discarded, report.overlays, report.baseMatches.length);
