/// <reference types="vite/client" />

export interface LocalModeAddon {
  id: string;
  label: string;
  toastOn: string;
  toastOff: string;
  titleOn: string;
  titleOff: string;
  accentColor: string;
  defaultSystemPrompt: string;
  buildSystemBlock: (charName: string, userName: string) => string;
  recencyHint: string;
}

const modules = import.meta.glob<{ localModeAddon?: LocalModeAddon }>('../local/customMode.ts', {
  eager: true,
});

export function getLocalModeAddon(): LocalModeAddon | null {
  for (const mod of Object.values(modules)) {
    if (mod?.localModeAddon) return mod.localModeAddon;
  }
  return null;
}
