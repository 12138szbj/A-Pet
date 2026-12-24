export interface MaterialTexBinding {
  baseColor: string;
  mask: string | null;
}

export interface FormVariant {
  id: string;
  name: string;
  materials: Record<string, MaterialTexBinding>;
}

export interface ClipMeta {
  name: string;
  durationMs: number | null;
}

export interface FlowSpec {
  enter: string | null;
  loop: string | null;
  exit: string | null;
  standBy?: string | null;
  mandatoryExit: boolean;
}

export interface PetFormManifest {
  renamed?: Record<string, string>;
  adapt?: Record<string, string>;
  accent?: string;
  bones?: string[];
  id: string;
  name: string;
  stage: number;
  model: {
    glb: string;
    scale: number;
    heightCm: number;
    yawOffsetDeg: number;
    groundOffsetY: number;
    shader: "toon" | "pbr" | "unlit";
    eyeMaterial?: string;
  };
  variants: FormVariant[];
  anchors: {
    root: string;
    pelvis: string;
    neck: string;
    head: string;
    headTip: string;
    mouth: string;
    leftFoot: string;
    rightFoot: string;
  };
  animations: {
    slots: Record<string, string | null>;
    allClips: ClipMeta[];
  };
  flows: Record<string, FlowSpec>;
  audio: {
    voice: Record<string, string>;
    sfx: Record<string, string>;
    defaultPitch: number;
    format: string;
  };
}

export interface PetManifest {
  schemaVersion: string;
  id: string;
  name: string;
  source?: {
    origin?: string;
    bookId?: number | null;
    exportedAt?: string;
  };
  renderer: "glb3d" | "layered2d" | "gif2d";
  defaultForm: string;
  defaultVariant: string;
  forms: PetFormManifest[];
  interaction: {
    pinch: {
      enabled: boolean;
      radiusPercent: number;
      stretchPercent: number;
      bounceMs: number;
      protectEyeMaterial?: string;
    };
    musicReact: {
      enabled: boolean;
      style: "nod" | "bounce" | "sway";
      sensitivity: number;
    };
    progressivePlay: {
      enabled: boolean;
      decayDelayMs: number;
      stageThresholds: number[];
    };
  };
  dialogue: {
    persona: string;
    lineGapSeconds: number;
    bubbleMs: number;
    clickLines: string[];
    idleLines: string[];
    patLines: string[];
    pinchLines: string[];
    stage1Lines: string[];
    stage2Lines: string[];
    stage3Lines: string[];
    fallbackLines: string[];
  };
}

export type RateKey = { at: number; rate: number };
export interface ClipTrimEdit {
  keys?: RateKey[];
  inTime: number;
  outTime: number;
  speed: number;
  loop: boolean;
  reverse: boolean;
}

export interface GifAsset {
  fileId?: string;
  id: string;
  label: string;
  starts: number[];
  duration: number;
  facing: -1 | 1;
  scale: number;
}

export interface Edge {
  from: number;
  to: number;
  weight: number;
  chance?: number;
  disabled?: boolean;
  branch?: 0 | 1;
}
export interface Graph {
  edges: Edge[];
  pos: Record<string, { x: number; y: number }>;
}
export type VoiceCard = { lang: string };
export type Gesture = {
  kind: "click" | "double" | "hold" | "middle" | "right" | "key" | "clock" | "interval" | "blank";
  count?: number;
  time?: string;
  minutes?: number;
  global?: boolean;
  mods: string;
  part: Region | "any";
  code: string;
  ms: number;
};
export type Rounds = { kind: "seconds" | "cycles"; min: number; max: number };
export interface SceneStep {
  wording?: Partial<Record<"sfw" | "nsfw", string>>;
  suggestion?: { key: string; text: string };
  fade?: number;
  newJump?: boolean;
  ref?: string;
  part?: Region;
  phase?: string;
  wait?: { kind: "pet" | "tap" | "rub" | "delay"; seconds: number };
  gate?: { after: number; reset: number };
  voice?: VoiceCard;
  rounds?: Rounds;

  pool?: boolean;
  label?: string;
  cut?: { clip: string; inTime: number; outTime: number; speed?: number; reverse: boolean };
  source: string; // @slot, a GLB clip or gif:<id>
  hold: number; // seconds to loop. Zero = one complete trimmed pass
  eye: number; // -1 follows the action
  line: string;
  motion: "still" | "walk" | "run" | "jump" | "cursor" | "project";
  angle: number; // -1 inherits the desktop camera
  speed: number; // relative to the source edit
}
export interface PetScene {
  muted?: boolean;
  gesture?: Gesture;
  graph?: Graph;
  title?: string;
  enabled: boolean;
  steps: SceneStep[];
}

export const regions = {
  head: "脸和耳朵",
  chest: "胸毛",
  tail: "尾巴",
  body: "身体",
  paws: "四肢",
  wings: "双翼",
};
export type Region = keyof typeof regions;
export function areasFor(formId: string = ""): Partial<typeof regions> {
  if (formId.startsWith("Fir_"))
    return {
      head: "额角与脸",
      chest: "胸肌与肩",
      paws: "拳头与臂焰",
      wings: "蝠翼",
      tail: "焰尾",
      body: "腰腹",
    };
  if (formId.startsWith("Gho_"))
    return {
      head: "龙首与下颌",
      chest: "颈部与胸甲",
      paws: "龙爪与四肢",
      wings: "龙翼",
      tail: "长尾",
      body: "腰背",
    };
  const { wings, ...wolf } = regions;
  return wolf;
}
export type Feedback = { line: string; eye: number; reaction: string };
export const defaultPinch = {
  follow: 30,
  squeeze: 40,
  radius: 27,
  stretch: 19,
  bounce: 440,
  feedback: {
    head: { line: "再挠一下耳朵！", eye: 1, reaction: "Happy" },
    chest: { line: "蓬松度检查通过。", eye: 6, reaction: "Relax" },
    tail: { line: "诶！尾巴会痒！", eye: 2, reaction: "Shock" },
    body: { line: "轻一点嘛。", eye: 5, reaction: "Show" },
    wings: { line: "别揪翅膀。", eye: 2, reaction: "Shock" },
    paws: { line: "挠到爪垫了！", eye: 3, reaction: "Alert" },
  } as Record<Region, Feedback>,
};
export const defaultPhysics = {
  walk: 94,
  run: 242,
  gravity: 1800,
  jumpHeight: 220,
  jumpTravel: 290,
  entry: 150,
  exit: 300,
  goal: 12,
  snap: 6,
  throwGain: 65,
  throwLimit: 1100,
  bounce: 38,
  dizzy: 1500,
  margin: 0,
  idleMin: 5,
  idleMax: 10,
};
export type Physics = typeof defaultPhysics;
export const defaultBehavior = {
  hidden: [] as string[],
  rapid: { taps: 3, window: 750, cooldown: 550 },
  drop: { low: 48, high: 320 },
  display: { id: "auto", offsets: {} as Record<string, number> },
};
export const soundDefaults = {
  master: 75,
  enabled: true,
  voice: 42,
  effects: 28,
  overrides: {} as Record<string, string>,
};
export interface PetRuntimeConfig {
  roster: {
    fruitKey?: string;
    quality?: "balanced" | "economy" | "smooth";
    running?: string[];
    visible: string[];
    profiles: Record<string, PetRuntimeConfig>;
  };
  nickname: string;
  lineStyle?: string;
  lineMode?: "sfw" | "nsfw";
  dialogueVersion?: number;
  care: { min: number; max: number };
  sound: typeof soundDefaults;
  modules: import("./motions").MotionRef[];
  behavior: typeof defaultBehavior;
  slices: { id: string; clip: string; label: string; base: ClipTrimEdit }[];
  physics: Physics;
  game: typeof defaultPinch;
  pitch: number;
  fillLight: number;
  keyPower: number;
  viewAngle: number;
  wander: boolean;
  links: Record<string, string>;
  scenes: Record<string, PetScene>;
  gifs: GifAsset[];
  packId: string;
  formId: string;
  variantId: string;
  petPixelHeight: number;
  outlineEnabled: boolean;
  outlineWidth: number; // pixel-normalized thickness, default 1.1
  outlineColor: string; // default "#2a1b38"
  celShading: boolean;
  keyAzimuth: number;
  keyElevation: number;
  rimLightIntensity: number;
  eyeExpression: number; // -1 = auto, 0..7 = manual atlas cell
  crossFadeSec: number; // default 0.22
  slotOverrides: Record<string, string>;
  clipEdits: Record<string, ClipTrimEdit>;
  pinchMode: boolean;
  quietMode: boolean;
}

export const DEFAULT_RUNTIME_CONFIG: PetRuntimeConfig = {
  roster: { visible: [], profiles: {} },
  nickname: "",
  care: { min: 12, max: 25 },
  modules: [],
  sound: soundDefaults,
  slices: [],
  game: defaultPinch,
  behavior: defaultBehavior,
  physics: defaultPhysics,
  pitch: 8,
  fillLight: 1.38,
  keyPower: 1.15,
  viewAngle: 27,
  wander: true,
  links: {},
  scenes: {},
  gifs: [],
  packId: "demon-wolf",
  formId: "Dem_Daemo3_001",
  variantId: "shiny",
  petPixelHeight: 260,
  outlineEnabled: true,
  outlineWidth: 1.1,
  outlineColor: "#281936",
  celShading: true,
  keyAzimuth: 35,
  keyElevation: 44,
  rimLightIntensity: 0.48,
  eyeExpression: -1,
  crossFadeSec: 0.22,
  slotOverrides: {},
  clipEdits: {},
  pinchMode: false,
  quietMode: false,
};

export const EYE_EXPRESSION_LABELS: Array<{ id: number; name: string; col: number; row: number }> = [
  { id: 0, name: "正常", col: 0, row: 0 },
  { id: 1, name: "弯眼", col: 1, row: 0 },
  { id: 2, name: "惊讶", col: 0, row: 1 },
  { id: 3, name: "半闭", col: 1, row: 2 },
  { id: 4, name: "闭眼", col: 0, row: 2 },
  { id: 5, name: "严肃", col: 1, row: 1 },
  { id: 6, name: "眯眼", col: 0, row: 3 },
  { id: 7, name: "晕眩蚊香", col: 1, row: 3 },
];

export const STANDARD_SLOT_LABELS: Record<string, string> = {
  idle: "待机 Idle",
  entry: "启动走入",
  leave: "退出跑走",
  walk: "行走 Walk",
  run: "奔跑 Run",
  drag: "托起",
  fall: "下落",
  land: "正常落地",
  landHeavy: "重落地眩晕",
  sleepStart: "入睡躺下",
  sleepLoop: "熟睡循环",
  sleepEnd: "苏醒起身",
  sleepStand: "站立打盹",
  happy: "开心 A · 抬头",
  relax: "放松乖巧",
  shock: "受惊吓",
  alert: "警觉张望",
  anger: "生气",
  sad: "失落",
  fear: "害怕",
  show: "开心 B · 坐下摇尾",
  askPat: "求摸摸 · 等待",
  callOut: "呼唤叫声",
  stun: "眩晕",
  skill3Start: "蓄力起手",
  skill3Loop: "蓄力循环",
  skill3End: "蓄力收招",
};
