import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import fs from "node:fs";
for (let f of fs.readdirSync("public/packs/demon-wolf/forms")) {
  let file = fs.readFileSync("public/packs/demon-wolf/forms/" + f + "/model.glb");
  let { scene, animations } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    "",
  );
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true),
    scale = 1.02 / (box.max.y - box.min.y),
    center = box.getCenter(new THREE.Vector3());
  scene.scale.setScalar(scale);
  scene.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  scene.updateMatrixWorld(true);
  console.log(f, scale, box, scene.position);
  let meshes = [];
  scene.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  const mixer = new THREE.AnimationMixer(scene);
  for (let clip of animations) {
    let t = clip.tracks.find((t) => t.name === "Root.position");
    if (t) for (let j = 0; j < t.values.length; j += 3) t.values[j] = t.values[j + 2] = 0;
    let action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    let bounds = [-26, 26, 0, -48, 48, -80, 80].map((deg) => [
      Math.sin((deg * Math.PI) / 180),
      Math.cos((deg * Math.PI) / 180),
      100,
      -100,
      100,
      -100,
      -100,
      0,
      0,
    ]);
    let p = new THREE.Vector3();
    let steps = Math.max(12, Math.round(clip.duration * 12));
    for (let i = 0; i <= steps; i++) {
      action.time = (clip.duration * i) / steps;
      mixer.update(0);
      scene.updateMatrixWorld(true);
      for (let e of bounds) e[7] = 100;
      for (let m of meshes) {
        for (let j = 0; j < m.geometry.attributes.position.count; j++) {
          m.getVertexPosition(j, p).applyMatrix4(m.matrixWorld);
          for (let e of bounds) {
            let x = e[1] * p.x + e[0] * p.z,
              y = 0.990268 * p.y - 0.139173 * (-e[0] * p.x + e[1] * p.z);
            if (x < e[2]) e[2] = x;
            if (x > e[3]) e[3] = x;
            if (y < e[4]) e[4] = y;
            if (y > e[5]) e[5] = y;
            if (y < e[7]) e[7] = y;
            e[8] = Math.max(e[8], Math.hypot(p.x, p.z));
          }
        }
      }
      for (let e of bounds) e[6] = Math.max(e[6], e[7]);
    }
    action.stop();
    console.log(
      clip.name.padEnd(12),
      bounds
        .slice(0, 2)
        .map((e) =>
          e
            .slice(2, 7)
            .map((v) => v.toFixed(2))
            .join(" "),
        )
        .join(" / "),
      "|all",
      Math.min(...bounds.map((e) => e[4])).toFixed(2),
      Math.max(...bounds.map((e) => e[5])).toFixed(2),
      bounds[0][8].toFixed(2),
    );
  }
}
