import { normalizeRoster } from "./companions";
import { step, prepareConfig } from "./actions";
import { DEFAULT_RUNTIME_CONFIG, PetManifest, PetRuntimeConfig } from "./types";

const STORAGE_KEY = "petv2.runtime.config.v9";
const DRAFT = "petv2.studio.draft.v9";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function loadSavedConfig(draft = false): PetRuntimeConfig {
  const base = structuredClone(DEFAULT_RUNTIME_CONFIG);
  try {
    const raw =
      (draft && localStorage.getItem(DRAFT)) ||
      (draft &&
        !localStorage.getItem("petv2.migrated.draft.v8") &&
        localStorage.getItem("petv2.studio.draft.v8")) ||
      (draft &&
        !localStorage.getItem("petv2.migrated.draft.v7") &&
        localStorage.getItem("petv2.studio.draft.v7")) ||
      (draft &&
        !localStorage.getItem("petv2.migrated.draft.v6") &&
        (localStorage.getItem("petv2.studio.draft.v6") ||
          (!localStorage.getItem("petv2.migrated.draft.v5") &&
            localStorage.getItem("petv2.studio.draft.v5")))) ||
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem("petv2.runtime.config.v8") ||
      localStorage.getItem("petv2.runtime.config.v7") ||
      localStorage.getItem("petv2.runtime.config.v6") ||
      localStorage.getItem("petv2.runtime.config.v5") ||
      localStorage.getItem("petv2.runtime.config.v4") ||
      localStorage.getItem("petv2.runtime.config.v3") ||
      localStorage.getItem("petv2.runtime.config.v2") ||
      localStorage.getItem("petv2.runtime.config.v1");
    if (!raw) {
      base.roster.running = [];
      return prepareConfig(base, true);
    }
    const parsed = JSON.parse(raw);
    if (!parsed.sound)
      for (const scene of Object.values(parsed.scenes ?? {}) as PetRuntimeConfig["scenes"][string][]) {
        for (const step of scene.steps)
          if (
            (step.source === "Jump" ||
              step.source === "@jump" ||
              parsed.slices?.some((v: any) => v.id === step.source && v.clip === "Jump")) &&
            step.motion === "still"
          )
            step.motion = "jump";
      }
    // Old inactive examples were never used for playback. Leave authored graphs intact.
    if (!parsed.behavior) {
      const legacy = {
        click: [step("@callOut", 0, "嗷呜！"), step("@happy")],
        impact: [step("@landHeavy", 0, "呜……摔晕了。"), step("@sad", 0, "下次轻点放我下来。")],
        rapid: [step("@shock", 0, "轻一点！"), step("@anger")],
        roam: [step("@walk", 3, "", "walk"), step("@run", 2, "", "run"), step("@alert")],
      };
      for (const [name, steps] of Object.entries(legacy)) {
        const old = parsed.scenes?.[name];
        if (
          old?.enabled === false &&
          !old.graph &&
          !old.title &&
          !Object.values(parsed.links || {}).includes(name) &&
          JSON.stringify(old.steps) === JSON.stringify(steps)
        )
          delete parsed.scenes[name];
      }
      if (parsed.slotOverrides?.drag === "DragHold") delete parsed.slotOverrides.drag;
    }
    const next = prepareConfig(
      {
        ...base,
        ...parsed,
        roster: parsed.roster,
        behavior: {
          ...base.behavior,
          ...parsed.behavior,
          ...Object.fromEntries(
            (["drop", "display", "rapid"] as const).map((k) => [
              k,
              { ...base.behavior[k], ...parsed.behavior?.[k] },
            ]),
          ),
        },
        sound: { ...base.sound, ...parsed.sound },
        physics: { ...base.physics, ...parsed.physics },
        game: { ...base.game, ...parsed.game, feedback: { ...base.game.feedback, ...parsed.game?.feedback } },
        slices: parsed.slices ?? [],
        scenes: parsed.scenes ?? {},
        gifs: parsed.gifs ?? [],
      },
      parsed.sound?.master === undefined,
    );
    if (draft && !localStorage.getItem("petv2.migrated.draft.v6")) {
      if (
        !localStorage.getItem(DRAFT) &&
        (localStorage.getItem("petv2.studio.draft.v6") ||
          (!localStorage.getItem("petv2.migrated.draft.v5") && localStorage.getItem("petv2.studio.draft.v5")))
      )
        saveDraft(next);
      localStorage.setItem("petv2.migrated.draft.v6", "1");
    }
    if (draft && !localStorage.getItem("petv2.migrated.draft.v7")) {
      if (!localStorage.getItem(DRAFT) && localStorage.getItem("petv2.studio.draft.v7")) saveDraft(next);
      localStorage.setItem("petv2.migrated.draft.v7", "1");
    }
    normalizeRoster(next);
    if (draft && !localStorage.getItem("petv2.migrated.draft.v8")) {
      if (!hasDraft() && localStorage.getItem("petv2.studio.draft.v8")) saveDraft(next);
      localStorage.setItem("petv2.migrated.draft.v8", "1");
    }
    return next;
  } catch {
    return prepareConfig(base, true);
  }
}

export function saveDraft(cfg: PetRuntimeConfig): void {
  localStorage.setItem(DRAFT, JSON.stringify(cfg));
}

export function clearDraft(): void {
  localStorage.setItem("petv2.migrated.draft.v8", "1");
  localStorage.removeItem(DRAFT);
}

export function hasDraft(): boolean {
  return localStorage.getItem(DRAFT) !== null;
}

export async function broadcastConfig(cfg: PetRuntimeConfig): Promise<void> {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("sync_pet_config", { payload: cfg });
  }
}

export async function listenConfigSync(cb: (cfg: PetRuntimeConfig) => void): Promise<() => void> {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        cb({ ...DEFAULT_RUNTIME_CONFIG, ...JSON.parse(e.newValue) });
      } catch {
        // ignore
      }
    }
  };
  if (!isTauriEnv()) window.addEventListener("storage", onStorage);

  let unlistenTauri: (() => void) | null = null;
  if (isTauriEnv()) {
    const { listen } = await import("@tauri-apps/api/event");
    unlistenTauri = await listen<PetRuntimeConfig>("pet-config-sync", (ev) => {
      if (ev.payload) {
        cb({ ...DEFAULT_RUNTIME_CONFIG, ...ev.payload });
      }
    });
  }

  return () => {
    window.removeEventListener("storage", onStorage);
    if (unlistenTauri) unlistenTauri();
  };
}

export async function fetchManifest(packId = "demon-wolf"): Promise<PetManifest> {
  const url = `/packs/${encodeURIComponent(packId)}/pet.manifest.json`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`无法加载角色包清单: ${url} (${resp.status})`);
  }
  const data = (await resp.json()) as PetManifest;
  if (packId === "demon-wolf")
    for (const f of data.forms) {
      Object.assign(f.animations.slots, {
        drag: "SwimIdle",
        swim: "Swim",
        land: "Landing",
        askPat: "AskPat",
      });
    }
  if (packId === "demon-wolf") {
    const extra = await fetch("/packs/demon-wolf/partners.json");
    if (!extra.ok) throw new Error("缺少伙伴目录 partners.json");
    data.forms.push(...(await extra.json()));
  }
  return data;
}

export async function tauriOpenStudio(): Promise<void> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("open_studio");
  } else {
    window.open("/studio.html", "_blank");
  }
}

export async function tauriSetPassthrough(ignore: boolean): Promise<void> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_pet_passthrough", { ignore });
  }
}

export async function tauriSetPassthroughLock(locked: boolean): Promise<void> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("set_passthrough_lock", { locked });
  }
}

export async function tauriQuitApp(): Promise<void> {
  if (isTauriEnv()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("quit_app");
  }
}
