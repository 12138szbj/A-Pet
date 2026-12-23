import { advanceTime, clamp } from "./actions";
import type { GifAsset, ClipTrimEdit } from "./types";

interface Frame {
  x: number;
  y: number;
  pixels: ImageData | null;
}
interface Strip {
  frames: Frame[];
  starts: number[];
  duration: number;
  width: number;
  height: number;
  left: number;
  top: number;
  bytes: number;
}

let connection: Promise<IDBDatabase> | undefined;
export async function fileStore(key: string, write?: Blob): Promise<Blob> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("petv2.media", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("gif");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  const db = await connection;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("gif", write ? "readwrite" : "readonly");
    const store = tx.objectStore("gif");
    const op = write ? store.put(write, key) : store.get(key);
    tx.oncomplete = () => (op.result ? resolve(write ?? op.result) : reject(Error("找不到 GIF 文件")));
    tx.onabort = () => reject(tx.error);
  });
}

export async function decode(file: Blob): Promise<Strip> {
  if (!("ImageDecoder" in window)) throw Error("当前 WebView2 无法逐帧解码 GIF");
  if (file.size > 24 * 1024 * 1024) throw Error("单个 GIF 请控制在 24 MB 内");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!/^GIF8[79]a/.test(String.fromCharCode(...data.slice(0, 6)))) throw Error("无效的 GIF 文件头");
  const w = data[6] + 256 * data[7],
    h = data[8] + 256 * data[9];
  if (!w || !h || w * h > 2048 * 2048 || w > 4096 || h > 4096) throw Error("GIF 画布过大或为空");
  const decoder = new ImageDecoder({ type: "image/gif", data, preferAnimation: true });
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const frames: Frame[] = [],
    starts: number[] = [];
  let left = w,
    top = h,
    right = 0,
    bottom = 0,
    duration = 0,
    bytes = 0;
  try {
    await decoder.tracks.ready;
    const n = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (!n || n > 900 || n * w * h > 150_000_000) throw Error("帧数或总像素超限，请分段导入");
    for (let i = 0; i < n; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      starts.push(duration);
      duration += Math.max(0.01, (image.duration || 100000) / 1e6);
      ctx.clearRect(0, 0, w, h);
      try {
        ctx.drawImage(image, 0, 0);
      } finally {
        image.close();
      }
      const rgba = ctx.getImageData(0, 0, w, h).data;
      let l = w,
        t = h,
        r = 0,
        b = 0;
      for (let y = 0, k = 3; y < h; y++)
        for (let x = 0; x < w; x++, k += 4) {
          if (rgba[k] < 8) continue;
          if (x < l) l = x;
          if (y < t) t = y;
          if (x >= r) r = x + 1;
          if (y >= b) b = y + 1;
        }
      if (r > l) {
        left = Math.min(left, l);
        top = Math.min(top, t);
        right = Math.max(right, r);
        bottom = Math.max(bottom, b);
        bytes += (r - l) * (b - t) * 4;
        if (bytes > 100 * 1024 * 1024) throw Error("解码后超过 100 MB，请缩小 GIF 或分段导入");
      }
      frames.push({ x: l, y: t, pixels: r > l ? ctx.getImageData(l, t, r - l, b - t) : null });
    }
    if (right <= left) throw Error("GIF 没有可见画面");
    return { frames, starts, duration, width: right - left, height: bottom - top, left, top, bytes };
  } finally {
    decoder.close();
  }
}

const cache = new Map<string, Strip>();
function remember(key: string, strip: Strip) {
  cache.delete(key);
  cache.set(key, strip);
  let sum = 0;
  for (const [id, s] of Array.from(cache.entries()).reverse()) {
    sum += s.bytes;
    if (sum > 128 * 1024 * 1024) cache.delete(id);
  }
}
export async function importGif(file: File): Promise<GifAsset> {
  const strip = await decode(file);
  const id = "gif:" + crypto.randomUUID();
  await fileStore(id, file);
  remember(id, strip);
  const right = /(行走2|奔跑2|右|right)/i.test(file.name);
  // The early 193×512 sheets have a large transparent top margin and use
  // roughly 176 px of standing height. Do not inflate the sleeping frames.
  const scale = /(入睡|睡着|苏醒|sleep)/i.test(file.name) ? Math.min(1, strip.height / 176) : 1;
  return {
    id,
    label: file.name,
    starts: strip.starts,
    duration: strip.duration,
    scale: clamp(scale, 0.25, 1),
    facing: right ? 1 : -1,
  };
}
export async function loadGif(asset: GifAsset): Promise<Strip> {
  const id = asset.fileId || asset.id;
  const strip = cache.get(id) ?? (await decode(await fileStore(id)));
  remember(id, strip);
  return strip;
}
export function frameIndex(starts: number[], time: number): number {
  let a = 0,
    b = starts.length;
  while (a + 1 < b) {
    const m = (a + b) >> 1;
    if (starts[m] <= time + 0.000001) a = m;
    else b = m;
  }
  return a;
}

export class GifLayer {
  readonly canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private strip: Strip | null = null;
  private asset: GifAsset | null = null;
  private edit!: ClipTrimEdit;
  private frame = -1;
  private flip = false;
  time = 0;
  constructor(container: HTMLElement) {
    this.canvas.hidden = true;
    this.canvas.className = "gif-layer";
    this.canvas.style.cssText = "position:absolute;bottom:0;left:50%;pointer-events:none;z-index:6";
    container.appendChild(this.canvas);
  }
  get active() {
    return this.strip !== null;
  }
  play(asset: GifAsset, strip: Strip, edit: ClipTrimEdit) {
    this.asset = asset;
    this.strip = strip;
    this.edit = edit;
    this.canvas.width = strip.width;
    this.canvas.height = strip.height;
    this.canvas.hidden = false;
    this.frame = -1;
    this.time = edit.reverse ? edit.outTime : edit.inTime;
    this.draw(0);
  }
  hide() {
    this.strip = null;
    this.asset = null;
    this.canvas.hidden = true;
  }
  layout(height: number, maxWidth: number, bottom: number, dir: number, offset = 0) {
    if (!this.strip || !this.asset) return;
    this.flip = dir !== this.asset.facing;
    const ratio = Math.min((height * this.asset.scale) / this.strip.height, maxWidth / this.strip.width);
    const style = this.canvas.style;
    style.width = this.strip.width * ratio + "px";
    style.height = this.strip.height * ratio + "px";
    style.bottom = bottom + "px";
    style.transform = "translateX(calc(-50% + " + offset + "px)) scaleX(" + (this.flip ? -1 : 1) + ")";
  }
  draw(dt: number) {
    if (!this.strip) return;
    if (dt > 0) this.time = advanceTime(this.time, dt, this.edit);
    const i = frameIndex(this.strip.starts, Math.min(this.time, this.edit.outTime - 0.00001));
    if (this.frame === i) return;
    this.frame = i;
    const f = this.strip.frames[i];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (f.pixels) this.ctx.putImageData(f.pixels, f.x - this.strip.left, f.y - this.strip.top);
  }
  hit(x: number, y: number): boolean {
    if (!this.strip) return false;
    const r = this.canvas.getBoundingClientRect();
    if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return false;
    const f = this.strip.frames[this.frame];
    if (!f?.pixels) return false;
    let u = Math.floor(((x - r.left) * this.strip.width) / r.width);
    if (this.flip) u = this.strip.width - 1 - u;
    u += this.strip.left - f.x;
    const v = Math.floor(((y - r.top) * this.strip.height) / r.height) + this.strip.top - f.y;
    return (
      u >= 0 &&
      v >= 0 &&
      u < f.pixels.width &&
      v < f.pixels.height &&
      f.pixels.data[(v * f.pixels.width + u) * 4 + 3] > 28
    );
  }
}
