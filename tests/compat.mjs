// node tests/compat.mjs path/to/previous/pack result.json
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { AnimationMixer, LoopOnce } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
const old = process.argv[2],
  base = "public/packs/demon-wolf";
const manifest = JSON.parse(fs.readFileSync(path.join(base, "pet.manifest.json")));
const load = async (dir, f) => {
  const b = fs.readFileSync(path.join(dir, f.model.glb));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "");
};
const records = [];
for (const f of manifest.forms) {
  const a = await load(old, f),
    b = await load(base, f),
    joints = [],
    materials = new Set();
  b.scene.traverse((n) => {
    if (n.isBone) {
      const prior = a.scene.getObjectByName(n.name);
      assert(prior);
      joints.push([prior, n]);
    }
    if (n.isMesh) materials.add(n.material.name);
  });
  for (const variant of f.variants)
    for (const mat of materials) {
      const entry = variant.materials[mat];
      assert(entry?.baseColor, mat);
      for (const file of [entry.baseColor, entry.mask].filter(Boolean)) {
        assert(fs.statSync(path.join(base, file)).size > 128, file);
      }
    }
  assert.equal(joints.length, 106);
  const stats = [];
  for (const ca of a.animations) {
    const cb = b.animations.find((v) => v.name === ca.name);
    assert(cb);
    assert(Math.abs(ca.duration - cb.duration) < 0.04);
    const init = (obj, clip) => {
      const mixer = new AnimationMixer(obj.scene);
      const act = mixer.clipAction(clip).setLoop(LoopOnce, 1);
      act.clampWhenFinished = true;
      act.play();
      return mixer;
    };
    const ma = init(a, ca),
      mb = init(b, cb);
    let pos = 0,
      angle = 0,
      root = 0;
    for (let i = 0; i <= 20; i++) {
      ma.setTime((ca.duration * i) / 20);
      mb.setTime((cb.duration * i) / 20);
      for (const [na, nb] of joints) {
        const dist = na.position.distanceTo(nb.position);
        if (na.name === "Root") root = Math.max(root, dist);
        else pos = Math.max(pos, dist);
        angle = Math.max(
          angle,
          (na.quaternion.clone().normalize().angleTo(nb.quaternion.clone().normalize()) * 180) / Math.PI,
        );
      }
    }
    ma.stopAllAction();
    mb.stopAllAction();
    stats.push({ clip: ca.name, duration: cb.duration, maxPosition: pos, maxAngleDeg: angle, root });
  }
  const top = Math.max(...stats.map((s) => s.maxAngleDeg)),
    distance = Math.max(...stats.map((s) => s.maxPosition));
  console.log(
    f.name,
    joints.length,
    "关节",
    materials.size,
    "材质",
    stats.length,
    "条同名旧动作，局部旋转最大角差",
    top,
    "局部位置最大差",
    distance,
  );
  records.push({
    name: f.name,
    materials: [...materials],
    variants: f.variants.map((v) => v.name),
    samplesPerClip: 21,
    stats,
  });
}
fs.writeFileSync(process.argv[3], JSON.stringify(records, null, 2));
