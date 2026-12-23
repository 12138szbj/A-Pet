import type { Gesture, PetRuntimeConfig } from "./types";
import { regions } from "./types";
export const kin = {
  click: "左键单击",
  double: "左键双击",
  hold: "长按后放开",
  middle: "中键单击",
  right: "右键组合",
  key: "键盘快捷键",
  clock: "每日定时",
  interval: "间隔提醒",
  blank: "桌面空白连点",
};
export const modifiers = (e: MouseEvent | KeyboardEvent) =>
  [e.ctrlKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : ""].filter(Boolean).join("+");
export const describe = (g: Gesture) =>
  g.kind === "clock"
    ? "每天 " + g.time
    : g.kind === "interval"
      ? "每 " + g.minutes + " 分钟"
      : g.kind === "blank"
        ? "桌面空白 " + g.count + " 连点"
        : [
            g.mods,
            g.kind === "key" ? g.code : kin[g.kind],
            g.kind !== "key" && g.part !== "any" ? regions[g.part] : "",
          ]
            .filter(Boolean)
            .join(" + ");
export function response(
  cfg: PetRuntimeConfig,
  kind: Gesture["kind"],
  mods: string,
  part: string,
  code = "",
  held = 0,
) {
  const candidates = Object.entries(cfg.scenes).filter(([id, s]) => {
    const g = s.gesture;
    return (
      id.startsWith("combo-") &&
      s.enabled &&
      g &&
      g.kind === kind &&
      g.mods === mods &&
      (kind === "key" ? g.code === code : g.part === "any" || g.part === part) &&
      (kind !== "hold" || held >= g.ms)
    );
  });
  return (
    candidates.sort(
      (a, b) => Number(a[1].gesture!.part === "any") - Number(b[1].gesture!.part === "any"),
    )[0]?.[0] || ""
  );
}
export const dropTier = (h: number, t: { low: number; high: number }) =>
  h < t.low ? "low" : h < t.high ? "land" : "impact";
export const languages = {
  "zh-CN": "中文（普通话）",
  "zh-TW": "中文（台湾）",
  "zh-HK": "中文（粤语）",
  "en-US": "英语",
  "ja-JP": "日语",
  "ko-KR": "韩语",
  "fr-FR": "法语",
  "de-DE": "德语",
  "es-ES": "西班牙语",
  "ru-RU": "俄语",
};
