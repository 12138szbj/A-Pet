import type { Palette } from "./today";
export function extract(im: HTMLImageElement): string[];
export function atmosphere(
  cv: HTMLElement,
  enabled: () => boolean,
  theme: () => Palette,
  state: () => { cards: HTMLElement[]; index: number; focus: boolean; slide: number },
): { (): void; hold(v: boolean): void; portal(v: number): void };
export function fieldStep(
  t: number,
  dt: number,
  x: number,
  y: number,
  kick: number,
  animated: boolean,
  force: string,
  rhythm: string,
): void;
export function fieldSlot(
  layout: number,
  i: number,
  total: number,
): { x: number; y: number; z: number; size: number; rx: number; ry: number; alpha: number };
