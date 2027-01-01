import { createDefaultState, DEFAULT_BEHAVIOR, DEFAULT_PRESETS, DEFAULT_PROMPTS } from '../defaults';
import type { ApiMode, ApiPreset, AppState } from '../types';
import { resolveProvider } from '../utils/providers';

const LOCAL_STORAGE_KEY = 'rp-phone-ui-state-v1';
const SYNC_CLIENT_ID = `cli-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;

export function getSyncClientId(): string {
  return SYNC_CLIENT_ID;
}

export function subscribeStateSync(
  onRemoteUpdate: (updatedAt: number) => void,
): () => void {
  if (isDemoMode() || typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }
  const es = new EventSource('/api/state/events');
  es.onmessage = (evt) => {
    try {
      const data = JSON.parse(evt.data) as { updatedAt?: number; clientId?: string };
      if (data.clientId && data.clientId === SYNC_CLIENT_ID) return;
      if (typeof data.updatedAt === 'number') {
        onRemoteUpdate(data.updatedAt);
      }
    } catch {
      // ignore malformed SSE payloads
    }
  };
  return () => {
    es.close();
  };
}

function mergeWithDefaults(parsed: Partial<AppState> | null | undefined): AppState {
  const base = createDefaultState();
  if (!parsed || typeof parsed !== 'object') return base;

  const presets =
    Array.isArray(parsed.settings?.presets) && parsed.settings.presets.length > 0
      ? parsed.settings.presets.map((p) =>
          p.contextMessages === 40 &&
          (p.id === 'preset-iq2m-stable' || p.id === 'preset-expressive' || p.id === 'preset-crisp')
            ? { ...p, contextMessages: 120 }
            : p,
        )
      : DEFAULT_PRESETS;

  const personas =
    Array.isArray(parsed.personas) && parsed.personas.length > 0 ? parsed.personas : base.personas;

  const characters = Array.isArray(parsed.characters) ? parsed.characters : [];
  const chats = Array.isArray(parsed.chats) ? parsed.chats : [];
  const moments = Array.isArray(parsed.moments) ? parsed.moments : [];
  const now = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();

  const activePersonaId =
    parsed.settings?.activePersonaId && personas.some((p) => p.id === parsed.settings?.activePersonaId)
      ? parsed.settings.activePersonaId
      : personas[0].id;

  const koboldUrl =
    typeof parsed.settings?.koboldUrl === 'string' && parsed.settings.koboldUrl.trim()
      ? parsed.settings.koboldUrl.trim()
      : '/kobold';
  const apiKey = typeof parsed.settings?.apiKey === 'string' ? parsed.settings.apiKey : '';
  const modelName =
    typeof parsed.settings?.modelName === 'string' ? parsed.settings.modelName : '';
  const resolvedProvider = resolveProvider(parsed.settings?.providerId, koboldUrl);

  const rawApiPresets = Array.isArray(parsed.settings?.apiPresets)
    ? parsed.settings.apiPresets
    : [];
  const cleanedApiPresets: ApiPreset[] = rawApiPresets.flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return [];
    const rawPreset = raw as Partial<ApiPreset>;
    const ur =
      typeof rawPreset.koboldUrl === 'string' && rawPreset.koboldUrl.trim()
        ? rawPreset.koboldUrl.trim()
        : '/kobold';
    const provider = resolveProvider(rawPreset.providerId, ur);
    const rawMode: ApiMode | undefined =
      rawPreset.mode === 'local' || rawPreset.mode === 'api' ? rawPreset.mode : undefined;
    return [
      {
        id:
          typeof rawPreset.id === 'string' && rawPreset.id.trim()
            ? rawPreset.id.trim()
            : `api-preset-${index}`,
        name:
          typeof rawPreset.name === 'string' && rawPreset.name.trim()
            ? rawPreset.name.trim()
            : provider.label,
        providerId: provider.id,
        mode: provider.id === 'custom' ? rawMode || 'api' : provider.mode,
        koboldUrl: ur,
        apiKey: typeof rawPreset.apiKey === 'string' ? rawPreset.apiKey : '',
        modelName: typeof rawPreset.modelName === 'string' ? rawPreset.modelName : '',
      },
    ];
  });
  const apiPresets: ApiPreset[] =
    cleanedApiPresets.length > 0
      ? cleanedApiPresets
      : [
          {
            id: 'api-default',
            name: `${resolvedProvider.label}${
              resolvedProvider.mode === 'local' && resolvedProvider.id !== 'koboldcpp'
                ? ' (Local)'
                : ''
            }`,
            providerId: resolvedProvider.id,
            mode: resolvedProvider.mode,
            koboldUrl,
            apiKey,
            modelName,
          },
        ];
  const activeApiPresetId =
    parsed.settings?.activeApiPresetId &&
    apiPresets.some((p) => p.id === parsed.settings?.activeApiPresetId)
      ? parsed.settings.activeApiPresetId
      : apiPresets[0].id;

  // Migrate or normalize RP Sessions (preserves all existing chats in "Main Session" on first load)
  let sessions = Array.isArray(parsed.sessions) && parsed.sessions.length > 0 ? parsed.sessions : null;
  let activeSessionId = parsed.activeSessionId;

  if (!sessions) {
    sessions = [
      {
        id: 'session-default',
        name: 'Main Session',
        description: 'Default workspace',
        characterIds: characters.map((c) => c.id),
        chats,
        moments,
        activePersonaId,
        createdAt: now,
        updatedAt: now,
      },
    ];
    activeSessionId = 'session-default';
  } else if (!activeSessionId || !sessions.some((s) => s.id === activeSessionId)) {
    activeSessionId = sessions[0].id;
  }

  return {
    version: 1,
    updatedAt: now,
    characters,
    personas,
    chats,
    moments,
    sessions,
    activeSessionId,
    lorebook: Array.isArray(parsed.lorebook) ? parsed.lorebook : [],
    stickers: Array.isArray(parsed.stickers) ? parsed.stickers : [],
    settings: {
      ...(parsed.settings ?? {}),
      theme:
        parsed.settings?.theme === 'light' || parsed.settings?.theme === 'system'
          ? parsed.settings.theme
          : 'dark',
      accentColor: ['emerald', 'teal', 'blue', 'violet', 'rose', 'amber'].includes(
        parsed.settings?.accentColor || '',
      )
        ? parsed.settings?.accentColor
        : 'emerald',
      chatFontSize: ['compact', 'comfortable', 'large'].includes(
        parsed.settings?.chatFontSize || '',
      )
        ? parsed.settings?.chatFontSize
        : 'comfortable',
      uiScale:
        typeof parsed.settings?.uiScale === 'number' &&
        Number.isFinite(parsed.settings.uiScale)
          ? Math.max(80, Math.min(140, Math.round(parsed.settings.uiScale)))
          : 100,
      textScale:
        typeof parsed.settings?.textScale === 'number' &&
        Number.isFinite(parsed.settings.textScale)
          ? Math.max(80, Math.min(140, Math.round(parsed.settings.textScale)))
          : 100,
      showFullReply: parsed.settings?.showFullReply === true,
      wallpaperDim:
        typeof parsed.settings?.wallpaperDim === 'number' &&
        Number.isFinite(parsed.settings.wallpaperDim)
          ? Math.max(0, Math.min(70, parsed.settings.wallpaperDim))
          : 32,
      notificationsEnabled: parsed.settings?.notificationsEnabled !== false,
      apiMode: resolvedProvider.id === 'custom'
        ? parsed.settings?.apiMode === 'local'
          ? 'local'
          : 'api'
        : resolvedProvider.mode,
      providerId: resolvedProvider.id,
      apiPresets,
      activeApiPresetId,
      koboldUrl,
      apiKey,
      modelName,
      activePresetId:
        parsed.settings?.activePresetId && presets.some((p) => p.id === parsed.settings?.activePresetId)
          ? parsed.settings.activePresetId
          : presets[0].id,
      activePersonaId,
      presets,
      prompts: {
        ...DEFAULT_PROMPTS,
        ...(parsed.settings?.prompts ?? {}),
        // Upgrade older saved aiCreateGroupInstruction that predated [[VISIT]] support
        aiCreateGroupInstruction:
          parsed.settings?.prompts?.aiCreateGroupInstruction &&
          parsed.settings.prompts.aiCreateGroupInstruction.includes('VISIT')
            ? parsed.settings.prompts.aiCreateGroupInstruction
            : DEFAULT_PROMPTS.aiCreateGroupInstruction,
        // Upgrade older saved aiRichActionsInstruction that predated [[STICKER]] / [[MOOD]] support
        aiRichActionsInstruction:
          parsed.settings?.prompts?.aiRichActionsInstruction &&
          parsed.settings.prompts.aiRichActionsInstruction.includes('STICKER')
            ? parsed.settings.prompts.aiRichActionsInstruction
            : DEFAULT_PROMPTS.aiRichActionsInstruction,
      },
      behavior: {
        ...DEFAULT_BEHAVIOR,
        ...(parsed.settings?.behavior ?? {}),
      },
    },
  };
}

function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export async function loadAppState(): Promise<{ state: AppState; source: 'server' | 'local' | 'default' }> {
  if (isDemoMode()) {
    try {
      const res = await fetch('/demo-state.json', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as Partial<AppState>;
        return { state: mergeWithDefaults(json), source: 'server' };
      }
    } catch {
      // ignore
    }
  }

  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.status === 200) {
      const json = (await res.json()) as Partial<AppState>;
      const merged = mergeWithDefaults(json);
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore quota errors in localStorage mirror
      }
      return { state: merged, source: 'server' };
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      return { state: mergeWithDefaults(parsed), source: 'local' };
    }
  } catch {
    // Ignore parse errors
  }

  return { state: createDefaultState(), source: 'default' };
}

export async function fetchServerStateVersion(): Promise<number> {
  if (isDemoMode()) return 0;
  try {
    const res = await fetch('/api/state/version', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { updatedAt?: number };
      return typeof data.updatedAt === 'number' ? data.updatedAt : 0;
    }
  } catch {
    // ignore
  }
  return 0;
}

export async function saveAppState(
  state: AppState,
  baseVersion?: number,
): Promise<{ ok: boolean; updatedAt?: number; conflict?: boolean }> {
  if (isDemoMode()) return { ok: true };
  const payload = JSON.stringify(state);
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, payload);
  } catch {
    // Ignore browser quota errors; server file is primary
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Client-Id': SYNC_CLIENT_ID,
    };
    if (baseVersion && baseVersion > 0) {
      headers['X-Base-Version'] = String(baseVersion);
    }
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers,
      body: payload,
    });
    if (res.status === 409) {
      const data = (await res.json().catch(() => ({}))) as { updatedAt?: number };
      return { ok: false, conflict: true, updatedAt: data.updatedAt };
    }
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; updatedAt?: number };
    return { ok: true, updatedAt: data.updatedAt };
  } catch {
    return { ok: false };
  }
}

export async function fetchNetworkInfo(): Promise<{ port: number; urls: string[] }> {
  try {
    const res = await fetch('/api/network-info');
    if (res.ok) {
      return (await res.json()) as { port: number; urls: string[] };
    }
  } catch {
    // ignore
  }
  return { port: 5175, urls: [] };
}

export function exportStateAsJsonFile(state: AppState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dateStr = new Date().toISOString().slice(0, 10);
  a.download = `wechat-rp-backup-${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importStateFromJsonFile(file: File): Promise<AppState> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<AppState>;
  return mergeWithDefaults(parsed);
}
