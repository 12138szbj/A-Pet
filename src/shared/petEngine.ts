import { resolveRig, flame } from "./rigFix";
import { buildMotion, type MotionRef } from "./motions";
import { SoftGrab, partAt } from "./pinch";
import type { RateKey, PetRuntimeConfig } from "./types";
import { desktopClips } from "./derivedClips";
import { advanceTime, clamp } from "./actions";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EYE_EXPRESSION_LABELS, FormVariant, PetFormManifest, PetManifest } from "./types";

// Close the substitute carry loops in RAM only. Leave raw Idle, Run and Fly clips untouched.
function closeLoop(source: THREE.AnimationClip, name: string) {
  const copy = source.clone();
  copy.name = name;
  const a = new THREE.Quaternion(),
    b = new THREE.Quaternion();
  for (const t of copy.tracks) {
    const v = t.values,
      n = t.times.length,
      stride = t.getValueSize(),
      end = t.times[n - 1],
      span = Math.min(0.16, end * 0.2);
    if (n < 2 || span <= 0) continue;
    for (let i = n - 1; i > 0 && end - t.times[i] < span; i--) {
      const u = 1 - (end - t.times[i]) / span,
        f = u * u * (3 - 2 * u),
        k = i * stride;
      if (i === n - 1) v.set(v.subarray(0, stride), k);
      else if (stride === 4) a.fromArray(v, k).slerp(b.fromArray(v), f).normalize().toArray(v, k);
      else for (let j = 0; j < stride; j++) v[k + j] += (v[j] - v[k + j]) * f;
    }
  }
  return copy;
}
export interface EngineStyleOptions {
  outlineEnabled: boolean;
  outlineWidth: number;
  outlineColor: string;
  celShading: boolean;
  pitch: number;
  fillLight: number;
  keyPower: number;
  keyAzimuth: number;
  keyElevation: number;
  rimLightIntensity: number;
}

export interface PlayClipOptions {
  keys?: RateKey[];
  fadeSec?: number;
  loop?: boolean;
  speed?: number;
  inTime?: number;
  outTime?: number;
  reverse?: boolean;
  forceRestart?: boolean;
}

/**
 * Compute smooth position-welded normals so inverted-hull anime outlines
 * have ZERO cracked seams along UV or hard-edge splits (Genshin / Rocom technique).
 */
function ensureSmoothNormals(geometry: THREE.BufferGeometry): void {
  if (geometry.getAttribute("aSmoothNormal")) return;
  const pos = geometry.getAttribute("position");
  let norm = geometry.getAttribute("normal");
  if (!pos) return;
  if (!norm) {
    geometry.computeVertexNormals();
    norm = geometry.getAttribute("normal");
  }

  const buckets = new Map<string, [number, number, number]>();
  const count = pos.count;
  const keys = new Array<string>(count);

  for (let i = 0; i < count; i++) {
    const kx = Math.round(pos.getX(i) * 1000);
    const ky = Math.round(pos.getY(i) * 1000);
    const kz = Math.round(pos.getZ(i) * 1000);
    const key = `${kx}_${ky}_${kz}`;
    keys[i] = key;

    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const acc = buckets.get(key);
    if (acc) {
      acc[0] += nx;
      acc[1] += ny;
      acc[2] += nz;
    } else {
      buckets.set(key, [nx, ny, nz]);
    }
  }

  const smoothArr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const acc = buckets.get(keys[i])!;
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    smoothArr[i * 3] = acc[0] / len;
    smoothArr[i * 3 + 1] = acc[1] / len;
    smoothArr[i * 3 + 2] = acc[2] / len;
  }

  geometry.setAttribute("aSmoothNormal", new THREE.BufferAttribute(smoothArr, 3));
}

function createAnimeToonGradient(): THREE.DataTexture {
  // 4-step bright cel-shaded ramp matching rocom-pets anime look:
  // Keeps white fur luminous without dark muddy shadows
  const data = new Uint8Array([
    186,
    182,
    206,
    255, // soft lavender-tinted shadow band
    224,
    222,
    236,
    255, // mid shadow
    248,
    248,
    252,
    255, // lit
    255,
    255,
    255,
    255, // highlight
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createOutlineShaderMaterial(colorHex: string, pixelWidth: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    depthTest: true,
    transparent: false,
    uniforms: {
      uOutlineColor: { value: new THREE.Color(colorHex) },
      uOutlinePx: { value: pixelWidth },
      uResolution: { value: new THREE.Vector2(1280, 720) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSmoothNormal;
      uniform float uOutlinePx;
      uniform vec2 uResolution;
      #include <skinning_pars_vertex>

      void main() {
        vec3 transformed = vec3(position);
        vec3 objectNormal = aSmoothNormal;

        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>

        vec4 mvPos = modelViewMatrix * vec4(transformed, 1.0);
        vec4 clipPos = projectionMatrix * mvPos;

        vec3 viewNormal = normalize(normalMatrix * objectNormal);
        vec2 clipNormal = normalize((projectionMatrix * vec4(viewNormal, 0.0)).xy + vec2(1e-5));

        // Screen-space consistent anime contour width (looks crisp at any zoom or pet size)
        vec2 offsetNdc = clipNormal * (uOutlinePx * 2.0 / max(uResolution, vec2(1.0)));
        clipPos.xy += offsetNdc * clipPos.w;
        // Slight Z push back so interior creases don't z-fight with front faces
        clipPos.z += 0.00045 * clipPos.w;

        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uOutlineColor;
      void main() {
        gl_FragColor = vec4(uOutlineColor, 1.0);
      }
    `,
  });
}

export class Pet3DEngine {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly stage = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 20);
  private stageScale = 0;
  private stageFloor = 0;
  private limitHeight = Infinity;
  private stageLift = 0;
  private w = 1;
  private h = 1;
  private box = { left: 0, right: 0, top: 0, bottom: 0 };
  private stagePoint = new THREE.Vector3();
  private fade = { elapsed: 0, seconds: 0 };
  private layers = new Map<THREE.AnimationAction, { start: number }>();

  private readonly loader = new GLTFLoader();
  private readonly texLoader = new THREE.TextureLoader();
  private readonly toonGradient: THREE.DataTexture;

  private readonly petPivot = new THREE.Group();
  private readonly modelHolder = new THREE.Group();
  private readonly outlineGroup = new THREE.Group();
  private shadowMesh: THREE.Mesh;

  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;

  private mixer: THREE.AnimationMixer | null = null;
  private alternate = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();
  private clips = new Map<string, THREE.AnimationClip>();
  private currentAction: THREE.AnimationAction | null = null;
  private currentClipName = "";
  private activeTrim: {
    keys?: RateKey[];
    inTime: number;
    outTime: number;
    loop: boolean;
    reverse: boolean;
    speed: number;
  } | null = null;
  private paused = false;

  private loadedRoot: THREE.Object3D | null = null;
  private bodyMaterials = new Map<string, THREE.Material>();
  private eyeMaterial: THREE.MeshBasicMaterial | null = null;
  private eyeTexture: THREE.Texture | null = null;
  private outlineMaterials: THREE.ShaderMaterial[] = [];
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private hitMeshes: THREE.Object3D[] = [];

  private style: EngineStyleOptions = {
    outlineEnabled: true,
    outlineWidth: 1.1,
    outlineColor: "#281936",
    celShading: true,
    pitch: 8,
    fillLight: 1.38,
    keyPower: 1.15,
    keyAzimuth: 35,
    keyElevation: 44,
    rimLightIntensity: 0.48,
  };

  // Eye & Blink state
  private manualEyeExpr = -1; // -1 = auto
  private autoEyeExpr = 0;
  private blinkTimer = 3.2;
  private blinkRemaining = 0;

  readonly pinch = new SoftGrab();
  private currentManifest: PetManifest | null = null;
  private currentForm: PetFormManifest | null = null;
  private currentPackBaseUrl = "/packs/demon-wolf";
  private customModelLabel: string | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();

  constructor(canvas: HTMLCanvasElement, options?: { transparent?: boolean; pixelLimit?: number }) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: options?.transparent ?? true,
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options?.pixelLimit ?? 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 0);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 100);
    this.camera.position.set(0, 0.62, 2.75);
    this.camera.lookAt(0, 0.48, 0);

    this.toonGradient = createAnimeToonGradient();

    // Bright, crisp anime 3-point lighting matching rkpet.whoisnian.com
    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0xd8d0ec, 1.38);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfffaff, 1.15);
    this.keyLight.position.set(2.2, 3.8, 3.2);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xcab6ff, this.style.rimLightIntensity);
    this.rimLight.position.set(-2.5, 2.0, -2.6);
    this.scene.add(this.rimLight);

    // Soft grounding contact shadow right under paws
    const shadowTex = this.createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1.05, 0.62);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.34,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.002;
    this.petPivot.add(this.shadowMesh);

    this.petPivot.add(this.modelHolder);
    this.petPivot.add(this.outlineGroup);
    this.scene.add(this.petPivot);
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, "rgba(22, 14, 38, 0.72)");
    grad.addColorStop(0.55, "rgba(22, 14, 38, 0.25)");
    grad.addColorStop(1, "rgba(22, 14, 38, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const dpr = this.renderer.getPixelRatio();
    for (const mat of this.outlineMaterials) {
      mat.uniforms.uResolution.value.set(w * dpr, h * dpr);
    }
  }

  /** Fixed-scale, slightly elevated GIF framing. Use the free camera at scale 0. */
  public setStage(scale: number, floor = 0, maxHeight = Infinity): void {
    this.limitHeight = maxHeight;
    this.stageScale = scale;
    this.stageFloor = floor;
    this.stage.position.set(
      0,
      Math.sin((this.style.pitch * Math.PI) / 180) * 5,
      Math.cos((this.style.pitch * Math.PI) / 180) * 5,
    );
    this.stage.lookAt(0, 0, 0);
    this.stage.updateMatrixWorld();
  }

  public getBounds() {
    return this.box;
  }

  private frameStage(dt: number): void {
    let scale = this.stageScale;
    if (!scale) return;
    let l = Infinity,
      r = -Infinity,
      b = Infinity,
      t = -Infinity;
    // Use actual skinned vertices, excluding duplicate outline geometry. A
    // single scale and resting floor stay fixed through a walk/run cycle.
    this.petPivot.updateMatrixWorld(true);
    const rad = (this.style.pitch * Math.PI) / 180,
      cos = Math.cos(rad),
      sin = Math.sin(rad);
    for (const obj of this.hitMeshes) {
      const mesh = obj as THREE.Mesh;
      const count = mesh.geometry.attributes.position.count;
      const p = this.stagePoint;
      for (let i = 0; i < count; i++) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        const y = p.y * cos - p.z * sin;
        if (p.x < l) l = p.x;
        if (p.x > r) r = p.x;
        if (y < b) b = y;
        if (y > t) t = y;
      }
    }
    if (!Number.isFinite(l)) return;
    const pad = Math.ceil(this.style.outlineWidth) + 4;
    scale = Math.min(
      scale,
      Math.max(1, this.w - pad * 2) / Math.max(0.01, r - l),
      Math.max(1, this.h - pad * 2) / Math.max(0.01, t - b),
      (this.limitHeight - 2 * pad) / (t - Math.min(-0.112, b)),
    );
    // Desktop uses a closer support plane. Never pin a moving paw to the floor.
    const base = this.stageFloor + scale * (Number.isFinite(this.limitHeight) ? 0.076 : 0.112) + pad;
    // Only extreme poses below the support plane need extra clearance.
    this.stageLift = Math.max(0, this.stageLift - dt * scale * 0.54, -b * scale + pad - base);
    const floor = clamp(base + this.stageLift, pad - b * scale, this.h - pad - t * scale);
    const shift = clamp(0, pad - this.w / 2 - l * scale, this.w / 2 - pad - r * scale);
    this.stage.left = (-this.w / 2 - shift) / scale;
    this.stage.right = (this.w / 2 - shift) / scale;
    this.stage.top = (this.h - floor) / scale;
    this.stage.bottom = -floor / scale;
    this.stage.updateProjectionMatrix();
    this.box = {
      left: l * scale + shift - pad,
      right: r * scale + shift + pad,
      top: t * scale + floor + pad,
      bottom: b * scale + floor - pad,
    };
  }

  public getPivot(): THREE.Group {
    return this.petPivot;
  }

  public stageJump(y: number) {
    this.petPivot.position.y = y;
    this.shadowMesh.position.y = 0.002 - y;
    this.setShadowOpacity(0.34 / (1 + 2.5 * y));
    this.shadowMesh.scale.setScalar(1 / (1 + 0.6 * y));
  }
  public setShadowVisible(visible: boolean): void {
    this.shadowMesh.visible = visible;
  }

  public setShadowOpacity(opacity: number): void {
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }

  async installMotions(refs: MotionRef[]) {
    const invalid: string[] = [];
    const bones = new Set(this.getBoneNames());
    const ids = new Set(refs.map((m) => m.id));
    for (const [id, take] of this.clips)
      if (id.startsWith("motion:") && !ids.has(id)) {
        this.mixer?.uncacheClip(take);
        this.clips.delete(id);
      }
    for (const ref of refs) {
      if (!ref.id.startsWith("motion:") || this.clips.has(ref.id)) continue;
      try {
        this.clips.set(ref.id, await buildMotion(ref, this.clips, bones));
      } catch (err) {
        invalid.push(ref.label + " · " + String(err));
      }
    }
    return invalid;
  }
  public getClipNames(): string[] {
    return Array.from(this.clips.keys());
  }

  public getClipDuration(name: string): number {
    return this.clips.get(name)?.duration ?? 0;
  }

  public getCurrentClipName(): string {
    return this.currentClipName;
  }

  public getPlaybackInfo(): { clip: string; time: number; duration: number; paused: boolean } {
    const duration = this.currentClipName ? this.getClipDuration(this.currentClipName) : 0;
    const time = this.currentAction ? this.currentAction.time : 0;
    return { clip: this.currentClipName, time, duration, paused: this.paused };
  }

  public getCustomModelLabel(): string | null {
    return this.customModelLabel;
  }

  public getBoneNames(): string[] {
    if (!this.loadedRoot) return [];
    const names: string[] = [];
    this.loadedRoot.traverse((o) => {
      if ((o as THREE.Bone).isBone) names.push(o.name);
    });
    return names;
  }

  public getMeshStats(): { meshes: number; triangles: number; bones: number; clips: number } {
    let meshes = 0;
    let triangles = 0;
    let bones = 0;
    if (this.loadedRoot) {
      this.loadedRoot.traverse((o) => {
        if ((o as THREE.Bone).isBone) bones++;
        if ((o as THREE.Mesh).isMesh) {
          meshes++;
          const g = (o as THREE.Mesh).geometry;
          if (g.index) triangles += Math.floor(g.index.count / 3);
          else if (g.attributes.position) triangles += Math.floor(g.attributes.position.count / 3);
        }
      });
    }
    return { meshes, triangles, bones, clips: this.clips.size };
  }

  private clearCurrentModel(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.layers.clear();
    this.pinch.reset();
    this.stageLift = 0;
    if (this.loadedRoot) {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const skeletons = new Set<THREE.Skeleton>();
      this.loadedRoot.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isMesh) return;
        geometries.add(m.geometry);
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => materials.add(mat));
        if (m.skeleton) skeletons.add(m.skeleton);
      });
      for (const g of geometries) g.dispose();
      for (const mat of materials) {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
      for (const sk of skeletons) sk.dispose();
    }
    this.alternate = new WeakMap();
    this.activeTrim = null;
    this.currentAction = null;
    this.currentClipName = "";
    this.clips.clear();
    this.bodyMaterials.clear();
    this.eyeMaterial = null;
    this.eyeTexture = null;
    this.outlineMaterials = [];
    this.hitMeshes = [];

    if (this.skeletonHelper) {
      this.scene.remove(this.skeletonHelper);
      this.skeletonHelper.dispose();
      this.skeletonHelper = null;
    }

    while (this.modelHolder.children.length > 0) {
      this.modelHolder.remove(this.modelHolder.children[0]);
    }
    while (this.outlineGroup.children.length > 0) {
      this.outlineGroup.remove(this.outlineGroup.children[0]);
    }
    this.loadedRoot = null;
  }

  public releaseModel() {
    this.clearCurrentModel();
    this.renderer.renderLists.dispose();
  }

  public dispose() {
    this.releaseModel();
    this.toonGradient.dispose();
    this.shadowMesh.geometry.dispose();
    (this.shadowMesh.material as THREE.MeshBasicMaterial).map?.dispose();
    (this.shadowMesh.material as THREE.MeshBasicMaterial).dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  public async loadPackForm(
    manifest: PetManifest,
    formId: string,
    variantId: string,
    packBaseUrl = `/packs/${manifest.id}`,
  ): Promise<void> {
    const form = manifest.forms.find((f) => f.id === formId) ?? manifest.forms[0];
    if (!form) throw new Error("角色包中没有可用形态");

    this.currentManifest = manifest;
    this.currentForm = form;
    this.currentPackBaseUrl = packBaseUrl;
    this.customModelLabel = null;

    const glbUrl = `${packBaseUrl}/${form.model.glb}`;
    const gltf = await this.loader.loadAsync(glbUrl);
    await this.setupLoadedGltf(gltf, form, variantId);
  }

  public async loadCustomGlb(arrayBuffer: ArrayBuffer, fileName: string): Promise<void> {
    const gltf = await this.loader.parseAsync(arrayBuffer, "");
    this.currentForm = null;
    this.customModelLabel = fileName;
    await this.setupLoadedGltf(gltf, null, "normal");
  }

  private async setupLoadedGltf(
    gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] },
    form: PetFormManifest | null,
    variantId: string,
  ): Promise<void> {
    this.clearCurrentModel();

    const root = gltf.scene;
    this.loadedRoot = root;

    if (form?.renamed) {
      resolveRig(gltf.animations, form.id);
      // The export's bind pose has a different pelvic height. Ground it in actual Idle.
      const idle = gltf.animations.find((c) => c.name === "World_Idle");
      if (idle) {
        const preview = new THREE.AnimationMixer(root);
        preview.clipAction(idle).play();
        preview.update(0);
      }
    }
    // Normalize scale & ground paws cleanly at Y = 0
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.y, 0.001);
    const normScale = 1.02 / maxDim;
    root.scale.setScalar(normScale);
    root.position.set(-center.x * normScale, -box.min.y * normScale, form ? 0.14 : -center.z * normScale);
    this.modelHolder.add(root);

    // Replace raw materials with Anime Cel-Shaded / Eye-Atlas materials & build welded outline pass
    const eyeMatName = form?.model?.eyeMaterial || "";
    this.buildMaterialsAndOutlines(root, eyeMatName);

    // Load variant textures (normal / shiny) if form manifest is present
    if (form) {
      await this.applyVariant(variantId);
    }

    // Register all animation clips
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of gltf.animations) {
      // Walk and Run translate Root by 2 and 3 units per loop. The desktop
      // physics moves the actor. Some continuation clips also begin metres off the origin.
      // Anchor horizontal translation at rest, retaining vertical motion and local bones.
      if (form) {
        const rootTrack = clip.tracks.find(
          (t) => t.name === form.anchors.root + ".position" || t.name === "Root.position",
        );
        if (rootTrack) {
          for (let i = 0; i < rootTrack.values.length; i += 3) {
            rootTrack.values[i] = 0;
            rootTrack.values[i + 2] = 0;
          }
        }
      }
      clip.name = form?.renamed?.[clip.name] ?? clip.name;
      this.clips.set(clip.name, clip);
    }

    if (form?.adapt) {
      for (const [alias, real] of Object.entries(form.adapt)) {
        const clip = this.clips.get(real);
        if (clip && !this.clips.has(alias))
          this.clips.set(alias, /Swim|DragHold/.test(alias) ? closeLoop(clip, alias) : clip);
      }
    } else if (form) desktopClips(this.clips, root);
    this.applyEyeUv();
    // Start Idle or first clip immediately
    const idleClip =
      form?.animations?.slots?.idle || (this.clips.has("Idle") ? "Idle" : gltf.animations[0]?.name);
    if (idleClip) {
      this.playClip(idleClip, { fadeSec: 0, loop: true });
    }

    this.applyStyle(this.style);
  }

  private buildMaterialsAndOutlines(root: THREE.Object3D, eyeMatName: string): void {
    const meshesToOutline: THREE.Mesh[] = [];
    const dpr = this.renderer.getPixelRatio();
    const resW = this.renderer.domElement.width || 1280 * dpr;
    const resH = this.renderer.domElement.height || 720 * dpr;

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.frustumCulled = false;
      this.hitMeshes.push(mesh);
      // Use the projected silhouette as broad phase. The skinned bind-pose
      // sphere is stale once the head or tail leaves its initial position.
      const skin = mesh as THREE.SkinnedMesh;
      if (skin.isSkinnedMesh) skin.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

      const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const matName = origMat?.name || mesh.name;
      const isEye = (eyeMatName && matName === eyeMatName) || /_Es$/i.test(matName);

      if (/_Fx$/i.test(matName)) {
        const map = (origMat as THREE.MeshStandardMaterial).map;
        if (map) map.colorSpace = THREE.SRGBColorSpace;
        mesh.material = flame(matName, map);
        mesh.renderOrder = 2;
        this.bodyMaterials.set(matName, mesh.material);
        return;
      }
      if (isEye) {
        const origMap = (origMat as THREE.MeshStandardMaterial)?.map ?? null;
        if (origMap) {
          origMap.colorSpace = THREE.SRGBColorSpace;
          origMap.flipY = false;
          origMap.wrapS = THREE.RepeatWrapping;
          origMap.wrapT = THREE.RepeatWrapping;
        }
        const eyeMat = new THREE.MeshBasicMaterial({
          name: matName,
          map: origMap,
          transparent: true,
          alphaTest: 0.08,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
          side: THREE.DoubleSide,
        });
        mesh.material = eyeMat;
        this.eyeMaterial = eyeMat;
        this.eyeTexture = origMap;
        this.bodyMaterials.set(matName, eyeMat);
      } else {
        const origMap = (origMat as THREE.MeshStandardMaterial)?.map ?? null;
        if (origMap) {
          origMap.colorSpace = THREE.SRGBColorSpace;
          origMap.flipY = false;
        }
        const origColor =
          (origMat as THREE.MeshStandardMaterial)?.color?.clone() ?? new THREE.Color(0xffffff);
        const toonMat = new THREE.MeshToonMaterial({
          name: matName,
          color: origMap ? new THREE.Color(0xffffff) : origColor,
          map: origMap,
          gradientMap: this.style.celShading ? this.toonGradient : null,
          side: THREE.FrontSide,
        });
        mesh.material = toonMat;
        this.bodyMaterials.set(matName, toonMat);
        meshesToOutline.push(mesh);
      }
    });

    // Build welded-normal inverted-hull outline meshes sharing exact skeleton
    for (const srcMesh of meshesToOutline) {
      ensureSmoothNormals(srcMesh.geometry);
      const outMat = createOutlineShaderMaterial(this.style.outlineColor, this.style.outlineWidth);
      outMat.uniforms.uResolution.value.set(resW, resH);
      this.outlineMaterials.push(outMat);

      let outMesh: THREE.Mesh;
      if ((srcMesh as THREE.SkinnedMesh).isSkinnedMesh) {
        const skinnedSrc = srcMesh as THREE.SkinnedMesh;
        const skinnedOut = new THREE.SkinnedMesh(srcMesh.geometry, outMat);
        skinnedOut.bind(skinnedSrc.skeleton, skinnedSrc.bindMatrix);
        skinnedOut.frustumCulled = false;
        skinnedOut.renderOrder = -1;
        outMesh = skinnedOut;
      } else {
        outMesh = new THREE.Mesh(srcMesh.geometry, outMat);
        outMesh.frustumCulled = false;
        outMesh.renderOrder = -1;
      }

      // Attach inside same parent as source mesh so transforms match 1:1
      if (srcMesh.parent) {
        outMesh.position.copy(srcMesh.position);
        outMesh.quaternion.copy(srcMesh.quaternion);
        outMesh.scale.copy(srcMesh.scale);
        outMesh.name = `${srcMesh.name}__outline`;
        outMesh.visible = this.style.outlineEnabled;
        srcMesh.parent.add(outMesh);
      }
    }
  }

  public async applyVariant(variantId: string): Promise<void> {
    if (!this.currentForm) return;
    const variant: FormVariant | undefined =
      this.currentForm.variants.find((v) => v.id === variantId) ?? this.currentForm.variants[0];
    if (!variant) return;

    const loads = Object.entries(variant.materials).map(async ([matName, binding]) => {
      const mat = this.bodyMaterials.get(matName);
      if (!mat || !binding.baseColor) return;
      const texUrl = `${this.currentPackBaseUrl}/${binding.baseColor}`;
      const tex = await this.texLoader.loadAsync(texUrl);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;

      if ("map" in mat) (mat as THREE.MeshBasicMaterial).map?.dispose();
      if (mat === this.eyeMaterial) {
        this.eyeTexture = tex;
        this.eyeMaterial.map = tex;
        this.eyeMaterial.needsUpdate = true;
        this.applyEyeUv();
      } else if ("map" in mat) {
        (mat as THREE.MeshToonMaterial).map = tex;
        (mat as THREE.MeshToonMaterial).color.setHex(0xffffff);
        mat.needsUpdate = true;
      }
    });

    await Promise.all(loads);
  }

  public applyStyle(partial: Partial<EngineStyleOptions>): void {
    for (const key of Object.keys(this.style) as (keyof EngineStyleOptions)[]) {
      if (partial[key] !== undefined) Object.assign(this.style, { [key]: partial[key] });
    }

    // Outline toggle, width, color
    const color = new THREE.Color(this.style.outlineColor);
    for (const mat of this.outlineMaterials) {
      mat.uniforms.uOutlineColor.value.copy(color);
      mat.uniforms.uOutlinePx.value = this.style.outlineWidth;
    }
    if (this.loadedRoot) {
      this.loadedRoot.traverse((o) => {
        if (o.name.endsWith("__outline")) {
          o.visible = this.style.outlineEnabled;
        }
      });
    }

    // Cel shading gradient toggle
    for (const mat of this.bodyMaterials.values()) {
      if ((mat as THREE.MeshToonMaterial).isMeshToonMaterial) {
        const tm = mat as THREE.MeshToonMaterial;
        tm.gradientMap = this.style.celShading ? this.toonGradient : null;
        tm.needsUpdate = true;
      }
    }

    this.hemiLight.intensity = this.style.fillLight;
    this.keyLight.intensity = this.style.keyPower;
    if (this.stageScale) this.setStage(this.stageScale, this.stageFloor, this.limitHeight);
    this.keyLight.position.setFromSphericalCoords(
      5,
      THREE.MathUtils.degToRad(90 - this.style.keyElevation),
      THREE.MathUtils.degToRad(this.style.keyAzimuth),
    );
    // Rim light intensity
    this.rimLight.intensity = this.style.rimLightIntensity;
  }

  public setShowSkeleton(show: boolean): void {
    if (show) {
      if (!this.skeletonHelper && this.loadedRoot) {
        this.skeletonHelper = new THREE.SkeletonHelper(this.loadedRoot);
        const lineMat = this.skeletonHelper.material as THREE.LineBasicMaterial;
        lineMat.depthTest = false;
        lineMat.transparent = true;
        lineMat.opacity = 0.85;
        this.skeletonHelper.renderOrder = 999;
        this.scene.add(this.skeletonHelper);
      }
      if (this.skeletonHelper) this.skeletonHelper.visible = true;
    } else if (this.skeletonHelper) {
      this.skeletonHelper.visible = false;
    }
  }

  public setManualEyeExpression(exprIndex: number): void {
    if (this.manualEyeExpr === exprIndex) return;
    this.manualEyeExpr = exprIndex;
    this.blinkRemaining = 0;
    this.applyEyeUv();
  }

  public setAutoEyeExpression(exprIndex: number): void {
    if (this.autoEyeExpr === exprIndex) return;
    this.autoEyeExpr = exprIndex;
    this.applyEyeUv();
  }

  private applyEyeUv(): void {
    if (!this.eyeTexture) return;
    let active = this.manualEyeExpr >= 0 ? this.manualEyeExpr : this.autoEyeExpr;
    if (this.manualEyeExpr < 0 && this.autoEyeExpr === 0 && this.blinkRemaining > 0) {
      active = 4; // Fully closed, including the king variants
    }
    const cell = EYE_EXPRESSION_LABELS[active] ?? EYE_EXPRESSION_LABELS[0];
    this.eyeTexture.offset.set(cell.col * 0.5, cell.row * 0.25);
  }

  public playClip(clipName: string, opts: PlayClipOptions = {}): boolean {
    if (!this.mixer) return false;
    const clip = this.clips.get(clipName);
    if (!clip) return false;

    const fadeSec = opts.fadeSec ?? 0.22;
    this.activeTrim = {
      keys: opts.keys,
      inTime: clamp(opts.inTime ?? 0, 0, Math.max(0, clip.duration - 0.001)),
      outTime: clamp(opts.outTime ?? clip.duration, 0.001, clip.duration),
      speed: opts.speed ?? 1,
      reverse: opts.reverse ?? false,
      loop: opts.loop ?? true,
    };
    const { inTime, reverse } = this.activeTrim;
    const outTime = (this.activeTrim.outTime = Math.max(inTime + 0.001, this.activeTrim.outTime));
    if (this.currentClipName === clipName && this.currentAction && !opts.forceRestart) {
      this.currentAction.time = clamp(this.currentAction.time, inTime, outTime);
      return true;
    }

    let nextAction = this.mixer.clipAction(clip);
    // Two cuts from the same take need distinct animation cursors during the blend.
    if (opts.forceRestart && fadeSec > 0 && this.currentAction === nextAction) {
      let copy = this.alternate.get(clip);
      if (!copy) {
        copy = new THREE.AnimationClip(clip.name + "__blend", clip.duration, clip.tracks);
        this.alternate.set(clip, copy);
      }
      nextAction = this.mixer.clipAction(copy);
    }
    const fading = this.currentAction && this.currentAction !== nextAction && fadeSec > 0.001;
    for (const [action, layer] of this.layers) {
      if (!fading) {
        action.stop();
        this.layers.delete(action);
      } else layer.start = action.getEffectiveWeight();
    }
    const start = fading ? (this.layers.get(nextAction)?.start ?? 0) : 1;
    this.layers.set(nextAction, { start });
    this.fade = { elapsed: 0, seconds: fading ? fadeSec : 0 };
    nextAction.reset();
    nextAction.setLoop(THREE.LoopOnce, 1);
    nextAction.clampWhenFinished = true;
    // Drive time explicitly. LoopRepeat normally wraps before IN/OUT can
    // be enforced and loses the remainder on a short or reversed edit.
    nextAction.paused = true;
    nextAction.time = reverse ? outTime : inTime;
    nextAction.setEffectiveWeight(start);
    nextAction.play();
    this.currentAction = nextAction;
    this.currentClipName = clipName;
    return true;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public seekTime(seconds: number, blend = false): void {
    if (!this.currentAction || !this.mixer) return;
    const dur = this.getClipDuration(this.currentClipName);
    const clamped = Math.max(0, Math.min(seconds, dur));
    this.currentAction.time = clamped;
    if (!blend) this.fade.elapsed = this.fade.seconds;
  }

  private pick(x: number, y: number) {
    if (!this.loadedRoot || !this.hitMeshes.length) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom)
      return;
    this.ndc.set(((x - rect.left) * 2) / rect.width - 1, 1 - ((y - rect.top) * 2) / rect.height);
    this.raycaster.setFromCamera(this.ndc, this.stageScale ? this.stage : this.camera);
    return this.raycaster.intersectObjects(this.hitMeshes, false)[0];
  }
  public regionAt(x: number, y: number) {
    const p = this.pick(x, y);
    return p ? partAt(p) : undefined;
  }
  public hitTestClientPoint(x: number, y: number) {
    return !!this.pick(x, y);
  }
  public grab(x: number, y: number, game: PetRuntimeConfig["game"]) {
    this.pinch.reset();
    const hit = this.pick(x, y);
    if (!hit) return;
    return this.pinch.begin(
      hit,
      this.hitMeshes,
      this.stageScale ? this.stage : this.camera,
      this.renderer.domElement.getBoundingClientRect().height,
      game,
    );
  }

  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);

    if (this.mixer && this.currentAction && this.activeTrim) {
      if (!this.paused) {
        this.currentAction.time = advanceTime(this.currentAction.time, safeDt, this.activeTrim);
        this.fade.elapsed += safeDt;
      }
      const t = this.fade.seconds > 0 ? Math.min(1, this.fade.elapsed / this.fade.seconds) : 1;
      const f = t * t * (3 - 2 * t);
      for (const [action, layer] of this.layers) {
        const target = action === this.currentAction ? 1 : 0;
        if (t === 1 && !target) {
          action.stop();
          this.layers.delete(action);
        } else action.setEffectiveWeight(layer.start * (1 - f) + target * f);
      }
      this.mixer.update(0);
    }
    this.pinch.tick(safeDt);
    // Natural eye blink timer
    if (this.manualEyeExpr < 0 && this.autoEyeExpr === 0) {
      if (this.blinkRemaining > 0) {
        this.blinkRemaining -= safeDt;
        if (this.blinkRemaining <= 0) {
          this.applyEyeUv();
        }
      } else {
        this.blinkTimer -= safeDt;
        if (this.blinkTimer <= 0) {
          this.blinkRemaining = 0.13;
          this.blinkTimer = 3.2 + Math.random() * 2.8;
          this.applyEyeUv();
        }
      }
    }

    this.frameStage(safeDt);
    this.renderer.render(this.scene, this.stageScale ? this.stage : this.camera);
  }
}
