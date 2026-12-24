const key = "apet.home.v1";
export type Palette = {
  colors: string[];
  active?: number;
  theme: "dark" | "light";
  name: string;
  cover: string;
};
export type HomeData = {
  direct?: boolean;
  autoTheme?: boolean;
  city: string;
  weather: boolean;
  showWork: boolean;
  clock: boolean;
  motion: boolean;
  idle: number;
  work: Record<string, string>;
  cards: Record<string, Palette>;
};
export const defaults = (): HomeData => ({
  city: "北京",
  weather: true,
  showWork: true,
  clock: true,
  motion: true,
  idle: 180,
  work: {},
  cards: {},
});
export function palette(data: HomeData, id: string) {
  const base =
    id === "fire"
      ? ["#50302a", "#d8783e", "#ffe39a", "#ffc583"]
      : id.startsWith("Gho")
        ? ["#3b2339", "#af416a", "#f6aabd", "#a2dbf9"]
        : ["#352459", "#7959c5", "#bba4ec", "#5eead4"];
  return (data.cards[id] ??= {
    colors: base,
    theme: localStorage.getItem("petv2.studio.theme") === "light" ? "light" : "dark",
    name: "",
    cover: "",
  });
}
export function readHome(): HomeData {
  try {
    return checkHome(JSON.parse(localStorage.getItem(key) || "null"));
  } catch {
    return defaults();
  }
}
export function checkHome(input: HomeData): HomeData {
  if (!input) return defaults();
  if (
    (input.autoTheme !== undefined && typeof input.autoTheme !== "boolean") ||
    (input.direct !== undefined && typeof input.direct !== "boolean") ||
    typeof input.city !== "string" ||
    input.city.length > 60 ||
    !Number.isInteger(input.idle) ||
    input.idle < 0 ||
    input.idle > 86400 ||
    ![input.weather, input.showWork, input.clock, input.motion].every((v) => typeof v === "boolean") ||
    !input.work ||
    !input.cards ||
    typeof input.work !== "object" ||
    typeof input.cards !== "object" ||
    Array.isArray(input.work) ||
    Array.isArray(input.cards)
  )
    throw Error("首页方案无效");
  for (const [day, value] of Object.entries(input.work))
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || typeof value !== "string" || value.length > 2000)
      throw Error("日程无效");
  for (const [id, c] of Object.entries(input.cards))
    if (
      !/^[\w-]+$/.test(id) ||
      !["dark", "light"].includes(c.theme) ||
      typeof c.name !== "string" ||
      !Array.isArray(c.colors) ||
      c.colors.length !== 4 ||
      (c.active !== undefined && ![0, 1, 2, 3].includes(c.active)) ||
      c.colors.some((v) => !/^#[\da-f]{6}$/i.test(v)) ||
      typeof c.cover !== "string" ||
      c.cover.length > 400000 ||
      (c.cover && !/^data:image\/(webp|png|jpeg);base64,[a-z0-9+/=]+$/i.test(c.cover))
    )
      throw Error("卡片配色或背景无效");
  return input;
}
export function saveHome(d: HomeData) {
  localStorage.setItem(key, JSON.stringify(checkHome(d)));
}
export function dayKey(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function localTheme(date = new Date()) {
  return date.getHours() >= 6 && date.getHours() < 18 ? "light" : "dark";
}
export function theme(profile: Palette, automatic = readHome().autoTheme !== false) {
  if (automatic) profile = { ...profile, theme: localTheme() };
  const root = document.documentElement,
    light = profile.theme === "light";
  root.dataset.theme = profile.theme;
  for (const id of ["dark", "light"])
    document
      .getElementById(id === "dark" ? "themeDark" : "themeLight")
      ?.setAttribute("aria-pressed", String(id === profile.theme));
  const [base, , glow, signal] = profile.colors;
  const accent = profile.colors[profile.active ?? 1];
  const properties: Record<string, string> = {
    "--partner": accent,
    "--card-ink": base,
    "--hue": accent,
    "--mist": glow,
    "--light-line": signal,
    "--accent": accent,
    "--accent-hi": "color-mix(in srgb," + accent + " 78%,white)",
    "--accent-ink":
      [1, 3, 5].reduce((v, n, i) => v + parseInt(accent.slice(n, n + 2), 16) * [0.299, 0.587, 0.114][i], 0) >
      165
        ? "#101824"
        : "#fff",
    "--glow": light ? "color-mix(in srgb," + accent + " 74%,#170c28)" : glow,
    "--signal": light ? "color-mix(in srgb," + signal + " 52%,#103239)" : signal,
    "--bg-aura": light
      ? "color-mix(in srgb," + glow + " 11%,#fff)"
      : "color-mix(in srgb," + base + " 72%,#100d20)",
    "--pane-bg": "color-mix(in srgb," + base + " 7%," + (light ? "#fff" : "#0b0a14") + ")",
    "--line-strong": "color-mix(in srgb," + accent + " 52%,transparent)",
  };
  for (const [k, v] of Object.entries(properties)) root.style.setProperty(k, v);
}
export async function weather(city: string) {
  const cached = JSON.parse(localStorage.getItem("apet.forecast") || "null");
  if (cached?.city === city && Date.now() - cached.time < 1800000) return cached.text as string;
  async function get(url: string) {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(8500),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!r.ok) throw Error("天气暂不可用");
    return r.json();
  }
  const geo = (
    await get(
      "https://geocoding-api.open-meteo.com/v1/search?count=1&language=zh&name=" + encodeURIComponent(city),
    )
  ).results?.[0];
  if (!geo) throw Error("请核对城市名");
  const now = (
    await get(
      "https://api.open-meteo.com/v1/forecast?latitude=" +
        Number(geo.latitude) +
        "&longitude=" +
        Number(geo.longitude) +
        "&current=temperature_2m,weather_code&timezone=auto",
    )
  ).current;
  if (!Number.isFinite(now?.temperature_2m) || !Number.isFinite(now?.weather_code)) throw Error("数据不完整");
  const k = now.weather_code,
    sky =
      k === 0
        ? "晴"
        : k <= 2
          ? "少云"
          : k === 3
            ? "阴"
            : k < 50
              ? "雾"
              : k < 60
                ? "毛毛雨"
                : k < 70
                  ? "雨"
                  : k < 80
                    ? "雪"
                    : k < 85
                      ? "阵雨"
                      : k < 90
                        ? "阵雪"
                        : "雷雨";
  const text = geo.name + " · " + sky + " " + Math.round(now.temperature_2m) + "°C";
  localStorage.setItem("apet.forecast", JSON.stringify({ text, city, time: Date.now() }));
  return text;
}
