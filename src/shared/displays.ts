import { isTauriEnv } from "./storage";
import type { PetRuntimeConfig } from "./types";

export type ScreenInfo = {
  id: string;
  primary: boolean;
  scale: number;
  x: number;
  y: number;
  w: number;
  h: number;
  left: number;
  top: number;
  width: number;
  height: number;
};
type View = PetRuntimeConfig["behavior"]["display"];
export async function scan(): Promise<ScreenInfo[]> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ScreenInfo[]>("detect_displays");
  }
  return [
    {
      id: "web",
      primary: true,
      scale: devicePixelRatio,
      x: 0,
      y: 0,
      w: innerWidth,
      h: innerHeight,
      left: 0,
      top: 0,
      width: innerWidth,
      height: innerHeight,
    },
  ];
}
export async function watch(fn: (items: ScreenInfo[]) => void) {
  let off = () => {};
  if (isTauriEnv()) {
    const { listen } = await import("@tauri-apps/api/event");
    off = await listen<ScreenInfo[]>("desktop-displays", (ev) => fn(ev.payload));
  }
  try {
    fn(await scan());
    return off;
  } catch (e) {
    off();
    throw e;
  }
}
export type Area = {
  id: string;
  left: number;
  right: number;
  top: number;
  floor: number;
  width: number;
  height: number;
  primary: boolean;
};
export function areas(list: ScreenInfo[], view: View, w: number, h: number): Area[] {
  if (!list.length)
    return [{ id: "web", left: 0, top: 0, right: w, floor: h, width: w, height: h, primary: true }];
  const ox = Math.min(...list.map((m) => m.x)),
    oy = Math.min(...list.map((m) => m.y));
  const sx = w / (Math.max(...list.map((m) => m.x + m.w)) - ox),
    sy = h / (Math.max(...list.map((m) => m.y + m.h)) - oy);
  return list.map((m) => {
    const left = (m.left - ox) * sx,
      top = (m.top - oy) * sy,
      width = m.width * sx;
    const offset = view.offsets[m.id] || 0;
    const floor = Math.min(
      (m.y + m.h - oy) * sy,
      Math.max(top + Math.min(m.height * sy, 180), (m.top + m.height - oy) * sy - offset * sy),
    );
    return {
      id: m.id,
      left,
      right: left + width,
      top,
      width,
      height: floor - top,
      floor,
      primary: m.primary,
    };
  });
}
export function choose(list: Area[], id: string, x?: number, y?: number) {
  const first = list.find((a) => a.primary) ?? list[0];
  if (id !== "auto" || x === undefined || y === undefined) return list.find((a) => a.id === id) ?? first;
  const dist = (a: Area) =>
    Math.max(0, a.left - x, x - a.right) ** 2 + Math.max(0, a.top - y, y - a.floor) ** 2;
  return list.reduce((p, q) => (dist(p) <= dist(q) ? p : q), first);
}
