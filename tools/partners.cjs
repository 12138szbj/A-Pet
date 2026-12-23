// cd 02_工程 && node tools/partners.cjs. Rebuild only the extra, supplied GLBs.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const originals = path.resolve(__dirname, "../../03_说明/模型原件"),
  root = path.resolve(__dirname, "../public/packs/demon-wolf");
const wolf = JSON.parse(fs.readFileSync(path.join(root, "pet.manifest.json"))).forms[0];
const sources = [
  ["005-火神_全56动作.glb", "Fir_XiaoHuoMiao3_001", "火神", "#ff975c", 56],
  ["005-火神_陪伴阿布的样子_全56动作.glb", "Fir_XiaoHuoMiao3Ar_001", "火神 · 陪伴阿布", "#ffd177", 56],
  ["469-冥古龙_全123动作.glb", "Gho_MingLong3Ar_001", "冥古龙", "#70d8e3", 123],
];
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

const previous = new Map(
  JSON.parse(fs.readFileSync(path.join(root, "partners.json"))).map((f) => [f.id, f.audio]),
);
const results = [],
  forms = [];
for (const [file, id, name, accent, expected] of sources) {
  const src = path.join(originals, file),
    g = read(src),
    m = g.m;
  assert.equal(m.asset.version, "2.0");
  assert.equal(m.animations.length, expected);
  assert.equal(m.skins.length, 1);
  assert(!m.buffers[0].uri && g.bin.length >= m.buffers[0].byteLength);
  for (const v of m.bufferViews) assert((v.byteOffset || 0) + v.byteLength <= g.bin.length);
  const joints = m.skins[0].joints.map((i) => m.nodes[i].name);
  assert.equal(new Set(joints).size, joints.length);
  const materials = m.materials.map((m) => m.name);
  const clips = [],
    names = {},
    all = new Set(),
    hashes = new Map(),
    duplicates = [];
  let verts = 0,
    tris = 0;
  for (const mesh of m.meshes)
    for (const p of mesh.primitives) {
      const pos = acc(g, p.attributes.POSITION),
        js = acc(g, p.attributes.JOINTS_0),
        ws = acc(g, p.attributes.WEIGHTS_0),
        idx = acc(g, p.indices);
      assert(
        pos.every(Number.isFinite) &&
          js.every((n) => n < joints.length) &&
          ws.every(Number.isFinite) &&
          idx.every((i) => i < pos.length / 3),
      );
      verts += pos.length / 3;
      tris += idx.length / 3;
    }
  for (const a of m.animations) {
    const dest = canonical(a.name);
    assert(!all.has(dest), "Collision " + dest);
    all.add(dest);
    const sig = crypto.createHash("sha256");
    let seconds = 0;
    for (const c of a.channels) {
      const s = a.samplers[c.sampler],
        t = acc(g, s.input),
        v = acc(g, s.output);
      assert(
        t.every((v, i) => Number.isFinite(v) && v >= 0 && (!i || v > t[i - 1])) && v.every(Number.isFinite),
        a.name,
      );
      assert.equal(v.length, t.length * (c.target.path === "rotation" ? 4 : 3));
      seconds = Math.max(seconds, t[t.length - 1]);
      sig
        .update(m.nodes[c.target.node].name + c.target.path + (s.interpolation || "LINEAR"))
        .update(t)
        .update(v);
    }
    assert(seconds > 0, a.name);
    const signature = sig.digest("hex");
    if (hashes.has(signature)) {
      duplicates.push([dest, hashes.get(signature)]);
      names[a.name] = hashes.get(signature);
      continue;
    }
    hashes.set(signature, dest);
    names[a.name] = dest;
    clips.push({ name: dest, durationMs: Math.round(seconds * 1000) });
  }
  const dragon = id.startsWith("Gho"),
    adapt = {};
  const direct = {
    Swim: "Run",
    SwimIdle: "Idle",
    SwimSlow: "Walk",
    RideSwim: "RideRun",
    AskPat: "Show",
    Jump: "CallOut",
    JumpFall: "RideIdle",
    Landing: "Alert",
    DragHold: "RideIdle",
    SleepStart: "SleepStand",
    SleepLoop: "SleepStand",
    SleepEnd: "Alert",
    SitDownLoop: "Idle",
    SitDownStart: "Relax",
    SitDownEnd: "Alert",
    TurnL180: "MoveL",
    TurnL45: "MoveL",
    TurnR180: "MoveR",
    TurnR45: "MoveR",
    Hit1Additive: "Hit1",
    BossAttack1: "Attack1",
    Born: "FlyShow",
    ...(dragon
      ? {
          Swim: "FlyGliding",
          SwimIdle: "FlyHover",
          SwimSlow: "RideFlyGliding",
          RideSwim: "RideFlyHover",
          DragHold: "FlyHover",
          Jump: "FlyStart",
          JumpFall: "FlyGliding",
          Landing: "FlyLanding",
        }
      : {}),
  };
  const available = new Set(clips.map((c) => c.name));
  for (const k of [...wolf.animations.allClips.map((c) => c.name), "Jump", "Landing", "AskPat", "DragHold"]) {
    if (available.has(k)) continue;
    const target = direct[k] || k.replace(/^BossSkill1|Skill[45]/, "Skill3").replace(/Loop[12]$/, "Loop");
    adapt[k] = available.has(target) ? target : available.has("Skill2Trans") ? "Skill2Trans" : "Idle";
  }
  for (const [dest, source] of duplicates) adapt[dest] = source;
  const rel = "forms/" + id + "/model.glb",
    dest = path.join(root, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  const report = {
    name,
    file,
    id,
    sha256: hash(fs.readFileSync(src)),
    verts,
    tris,
    bones: joints.length,
    raw: m.animations.length,
    unique: clips.length,
    duplicates,
    materials,
    images: m.images.map((i) => i.name),
    extensions: m.extensionsUsed || [],
    emitters: m.nodes.filter((n) => /particle|emitter|sparkle|vfx/i.test(n.name)).map((n) => n.name),
    adapt,
  };
  console.log(name, verts, tris, joints.length, clips.length, duplicates.length);
  results.push(report);
  forms.push({
    id,
    name,
    stage: 3,
    accent,
    bones: joints,
    renamed: names,
    adapt,
    model: { ...wolf.model, glb: rel, eyeMaterial: materials.find((n) => n.endsWith("_Es")) },
    variants: [{ id: "normal", name: "原生", materials: {} }],
    anchors: { ...wolf.anchors, root: "Root" },
    animations: { slots: wolf.animations.slots, allClips: clips },
    flows: wolf.flows,
    audio: previous.get(id) ?? { ...wolf.audio, voice: {}, sfx: {} },
  });
}
const metadata = fs
  .readdirSync(originals)
  .filter((f) => f.endsWith(".glb"))
  .map((file) => {
    const { m } = read(path.join(originals, file));
    return {
      file,
      materials: m.materials.map((m) => m.name),
      images: m.images.map((m) => m.name),
      extensions: m.extensionsUsed || [],
      emitters: m.nodes.filter((n) => /particle|emitter|sparkle|vfx/i.test(n.name)).map((n) => n.name),
    };
  });
const rigs = {};
for (const f of JSON.parse(fs.readFileSync(path.join(root, "pet.manifest.json"))).forms) {
  const { m } = read(path.join(root, f.model.glb));
  rigs[f.id] = m.skins[0].joints.map((j) => m.nodes[j].name);
}
fs.writeFileSync(path.join(root, "rigs.json"), JSON.stringify(rigs, null, 2));
fs.writeFileSync(path.join(root, "partners.json"), JSON.stringify(forms, null, 2));
fs.writeFileSync(
  path.join(__dirname, "../../04_自审/记录/新增模型与特效.json"),
  JSON.stringify({ results, metadata }, null, 2),
);
