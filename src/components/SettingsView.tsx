import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  FloppyDisk,
  Logs,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
} from './icons';
import { DEFAULT_PROMPTS } from '../defaults';
import { PROVIDERS, inferMode, normalizeProviderUrl, resolveProvider } from '../utils/providers';
import { fetchAvailableModels } from '../services/kobold';
import { fetchNetworkInfo } from '../services/storage';
import { DEFAULT_EDGE_VOICE, playNeuralVoice } from '../services/tts';
import { ACCENT_OPTIONS, FONT_SIZE_OPTIONS, resolveThemeMode } from '../utils/appearance';
import { getLocalModeAddon } from '../utils/localAddon';
import type {
  ApiMode,
  ApiPreset,
  AppSettings,
  AppState,
  LoreEntry,
  SamplerPreset,
  StickerItem,
  UserPersona,
} from '../types';
import { resizeImageToDataUrl } from '../utils/cardParser';
import { createId } from '../utils/id';
import {
  getBrowserNotificationPermission,
  playNotificationChime,
  playTypingTick,
  requestBrowserNotificationPermission,
  sendTestNotification,
  unlockAudio,
} from '../utils/sound';
import { Avatar } from './Avatar';
import { WALLPAPER_PRESETS } from './ChatWindow';
import { askConfirm } from './ConfirmDialog';
import { askText } from './PromptDialog';
import { Dropdown } from './Dropdown';
import { LogsView } from './LogsView';

interface SettingsViewProps {
  state: AppState;
  koboldStatus: { online: boolean; model: string | null; error?: string };
  onTestKobold: (logResult?: boolean) => void;
  onTriggerLivingWorld: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSavePersonas: (personas: UserPersona[], activePersonaId?: string) => void;
  onSaveLorebook: (entries: LoreEntry[]) => void;
  onSaveStickers: (items: StickerItem[]) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onResetAllChats: () => void;
}

type SettingsSection =
  | 'profile'
  | 'appearance'
  | 'connection'
  | 'samplers'
  | 'behavior'
  | 'notifications'
  | 'world'
  | 'stickers'
  | 'prompts'
  | 'data';

export function SettingsView({
  state,
  koboldStatus,
  onTestKobold,
  onTriggerLivingWorld,
  onUpdateSettings,
  onSavePersonas,
  onSaveLorebook,
  onSaveStickers,
  onExportBackup,
  onImportBackup,
  onResetAllChats,
}: SettingsViewProps) {
  const [section, setSection] = useState<SettingsSection>('profile');
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [ttsTestStatus, setTtsTestStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationPermission(),
  );
  const localAddon = getLocalModeAddon();

  const { settings, personas } = state;
  const resolvedTheme = resolveThemeMode(settings.theme);

  const handleEnableNotifications = async () => {
    unlockAudio();
    await requestBrowserNotificationPermission();
    setNotifPermission(getBrowserNotificationPermission());
  };

  const handleTestNotification = async () => {
    unlockAudio();
    const permission = await requestBrowserNotificationPermission();
    setNotifPermission(getBrowserNotificationPermission());
    if (permission === 'granted') {
      sendTestNotification();
    }
  };

  const refreshModels = async (logResult = false) => {
    setLoadingModels(true);
    try {
      const models = await fetchAvailableModels(
        settings.koboldUrl,
        settings.apiKey,
        logResult ? 'Model list' : undefined,
      );
      setModelOptions(models);
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingModels(true);
      const models = await fetchAvailableModels(settings.koboldUrl, settings.apiKey).catch(
        () => [] as string[],
      );
      if (!cancelled) {
        setModelOptions(models);
        setLoadingModels(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settings.koboldUrl, settings.apiKey]);
  const activePreset =
    settings.presets.find((p) => p.id === settings.activePresetId) || settings.presets[0];

  useEffect(() => {
    fetchNetworkInfo().then((info) => setLanUrls(info.urls));
  }, []);

  useEffect(() => {
    const refreshPermission = () => setNotifPermission(getBrowserNotificationPermission());
    refreshPermission();
    window.addEventListener('focus', refreshPermission);
    document.addEventListener('visibilitychange', refreshPermission);
    return () => {
      window.removeEventListener('focus', refreshPermission);
      document.removeEventListener('visibilitychange', refreshPermission);
    };
  }, []);

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedUrl(text);
      setTimeout(() => setCopiedUrl(null), 1800);
    });
  };

  const updateActivePreset = (patch: Partial<SamplerPreset>) => {
    const updated = settings.presets.map((p) =>
      p.id === activePreset.id ? { ...p, ...patch } : p,
    );
    onUpdateSettings({ presets: updated });
  };

  const addPreset = () => {
    const copy: SamplerPreset = {
      ...activePreset,
      id: createId('preset'),
      name: `${activePreset.name} (Copy)`,
    };
    onUpdateSettings({
      presets: [...settings.presets, copy],
      activePresetId: copy.id,
    });
  };

  const deleteActivePreset = () => {
    if (settings.presets.length <= 1) return;
    const next = settings.presets.filter((p) => p.id !== activePreset.id);
    onUpdateSettings({
      presets: next,
      activePresetId: next[0].id,
    });
  };

  const updatePersona = (id: string, patch: Partial<UserPersona>) => {
    onSavePersonas(personas.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const addPersona = () => {
    const p: UserPersona = {
      id: createId('persona'),
      name: `Persona ${personas.length + 1}`,
      bio: '',
      createdAt: Date.now(),
    };
    onSavePersonas([...personas, p], p.id);
  };

  const deletePersona = (id: string) => {
    if (personas.length <= 1) return;
    const next = personas.filter((p) => p.id !== id);
    const nextActive = settings.activePersonaId === id ? next[0].id : settings.activePersonaId;
    onSavePersonas(next, nextActive);
  };

  const apiPresets = settings.apiPresets ?? [];
  const currentProvider = resolveProvider(settings.providerId, settings.koboldUrl);
  const connectionMode: ApiMode = settings.apiMode || currentProvider.mode;
  const activeApiPreset = apiPresets.find((p) => p.id === settings.activeApiPresetId);
  const providerOptions = PROVIDERS.filter((p) => p.mode === connectionMode).map((p) => ({
    value: p.id,
    label: p.label,
  }));
  const providerValue =
    currentProvider.mode === connectionMode &&
    PROVIDERS.some((p) => p.id === currentProvider.id && p.mode === connectionMode)
      ? currentProvider.id
      : '';
  const hasManualModel = Boolean(
    settings.modelName && !modelOptions.includes(settings.modelName),
  );
  const modelValue =
    settings.modelName && (modelOptions.includes(settings.modelName) || hasManualModel)
      ? settings.modelName
      : '';
  const modelDropdownOptions = [
    { value: '', label: 'Auto — first suitable model' },
    ...modelOptions.map((m) => ({ value: m, label: m })),
    ...(hasManualModel && settings.modelName
      ? [{ value: settings.modelName, label: `${settings.modelName} (manual)` }]
      : []),
  ];

  const handleModeChange = (nextMode: ApiMode) => {
    if (nextMode === connectionMode) return;
    const fallback = PROVIDERS.find((p) => p.mode === nextMode);
    if (!fallback) return;
    const sameUrl =
      normalizeProviderUrl(settings.koboldUrl) === normalizeProviderUrl(fallback.url);
    onUpdateSettings({
      apiMode: nextMode,
      providerId: fallback.id,
      koboldUrl: fallback.url,
      modelName: '',
      ...(!sameUrl ? { apiKey: '' } : {}),
    });
  };

  const handleProviderChange = (providerId: string) => {
    const provider = PROVIDERS.find((p) => p.id === providerId);
    if (!provider) return;
    if (provider.id === 'custom') {
      onUpdateSettings({
        providerId: 'custom',
        apiMode: 'api',
        ...(currentProvider.id === 'custom'
          ? {}
          : { koboldUrl: '', modelName: '', apiKey: '' }),
      });
      return;
    }
    const switching = currentProvider.id !== provider.id;
    const sameUrl =
      normalizeProviderUrl(settings.koboldUrl) === normalizeProviderUrl(provider.url);
    onUpdateSettings({
      providerId: provider.id,
      apiMode: provider.mode,
      koboldUrl: provider.url,
      ...(switching ? { modelName: '' } : {}),
      ...(switching && !sameUrl ? { apiKey: '' } : {}),
    });
  };

  const handlePresetChange = (presetId: string) => {
    const preset = apiPresets.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateSettings({
      activeApiPresetId: preset.id,
      providerId: preset.providerId,
      apiMode: preset.mode || inferMode(preset.koboldUrl),
      koboldUrl: preset.koboldUrl,
      apiKey: preset.apiKey || '',
      modelName: preset.modelName || '',
    });
  };

  const handleSavePreset = async () => {
    const activePresetProvider = activeApiPreset
      ? resolveProvider(activeApiPreset.providerId, activeApiPreset.koboldUrl)
      : undefined;
    const sameAsActiveProvider =
      activeApiPreset &&
      (activePresetProvider?.id === currentProvider.id ||
        normalizeProviderUrl(activeApiPreset.koboldUrl) ===
          normalizeProviderUrl(settings.koboldUrl));
    const fallbackName =
      (sameAsActiveProvider ? activeApiPreset?.name : currentProvider.label) || 'API Preset';
    const name = await askText({
      title: 'Save API Preset',
      message: 'Use the same name to overwrite.',
      defaultValue: fallbackName,
      placeholder: 'Preset name',
      confirmLabel: 'Save',
    });
    if (!name) return;
    const snapshot = {
      providerId: currentProvider.id,
      mode: connectionMode,
      koboldUrl: settings.koboldUrl,
      apiKey: settings.apiKey || '',
      modelName: settings.modelName || '',
    };
    const existing = apiPresets.find(
      (p) => p.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      onUpdateSettings({
        apiPresets: apiPresets.map((p) =>
          p.id === existing.id ? { ...p, ...snapshot, name } : p,
        ),
        activeApiPresetId: existing.id,
      });
      return;
    }
    const created: ApiPreset = { id: createId('api'), name, ...snapshot };
    onUpdateSettings({
      apiPresets: [...apiPresets, created],
      activeApiPresetId: created.id,
    });
  };

  const handleDeletePreset = () => {
    if (!activeApiPreset || apiPresets.length <= 1) return;
    void askConfirm(`Delete API preset "${activeApiPreset.name}"?`, {
      title: 'Delete API Preset',
      confirmLabel: 'Delete',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      const next = apiPresets.filter((p) => p.id !== activeApiPreset.id);
      const nextActive = next[0];
      onUpdateSettings({
        apiPresets: next,
        activeApiPresetId: nextActive.id,
        providerId: nextActive.providerId,
        apiMode: nextActive.mode || inferMode(nextActive.koboldUrl),
        koboldUrl: nextActive.koboldUrl,
        apiKey: nextActive.apiKey || '',
        modelName: nextActive.modelName || '',
      });
    });
  };

  const navItems: { id: SettingsSection; label: string }[] = [
    { id: 'profile', label: 'Personas' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'connection', label: 'AI Connection' },
    { id: 'samplers', label: 'Samplers' },
    { id: 'behavior', label: 'Behavior' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'world', label: 'World Info' },
    { id: 'stickers', label: 'Stickers' },
    { id: 'prompts', label: 'Prompt Templates' },
    { id: 'data', label: 'Backup & Sync' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="panel-header">
        <span className="panel-title">Me & Settings</span>
        <div className="settings-header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowLogs(true)}
            title="Request logs"
          >
            <Logs size={14} /> Logs
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              onUpdateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
            }
          >
            {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      {/* Horizontal pill tabs so it works identically on mobile and desktop */}
      <div className="settings-tabs">
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`settings-tab ${section === item.id ? 'active' : ''}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="settings-scroll">
        {section === 'profile' && (
          <>
            <div className="section-card">
              <div className="section-card-title">
                <span>User Personas</span>
                <button className="btn btn-primary btn-sm" onClick={addPersona}>
                  <Plus size={14} /> New Persona
                </button>
              </div>

              {personas.map((persona) => {
                const isActive = persona.id === settings.activePersonaId;
                return (
                  <div
                    key={persona.id}
                    className={`persona-card ${isActive ? 'active' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                      <Avatar src={persona.avatar} name={persona.name} size={46} />
                      <div style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                          <Upload size={13} /> Avatar
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const url = await resizeImageToDataUrl(file, 200).catch(() => undefined);
                              if (url) updatePersona(persona.id, { avatar: url });
                            }}
                          />
                        </label>
                        {!isActive ? (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => onUpdateSettings({ activePersonaId: persona.id })}
                          >
                            Set as Default
                          </button>
                        ) : (
                          <span className="pill-tag green">Default Persona</span>
                        )}
                        {personas.length > 1 && (
                          <button
                            className="icon-btn danger"
                            title="Delete Persona"
                            onClick={() => deletePersona(persona.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="field">
                      <label>Display Name ({"{{user}}"})</label>
                      <input
                        type="text"
                        value={persona.name}
                        onChange={(e) => updatePersona(persona.id, { name: e.target.value })}
                      />
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>Bio / Persona Details ({"{{persona}}"})</label>
                      <textarea
                        placeholder="Short description of who you are in roleplay..."
                        value={persona.bio}
                        onChange={(e) => updatePersona(persona.id, { bio: e.target.value })}
                        style={{ minHeight: 58 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {section === 'appearance' && (
          <>
            <div className="section-card">
              <div className="section-card-title">Theme</div>
              <div className="choice-row">
                {(
                  [
                    { id: 'dark' as const, label: 'Dark', icon: <Moon size={16} /> },
                    { id: 'light' as const, label: 'Light', icon: <Sun size={16} /> },
                    { id: 'system' as const, label: 'System', icon: <Monitor size={16} /> },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`choice-pill ${settings.theme === option.id ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ theme: option.id })}
                  >
                    {option.icon}
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-title">Accent Color</div>
              <div className="accent-grid">
                {ACCENT_OPTIONS.map((option) => {
                  const active = (settings.accentColor || 'emerald') === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`accent-swatch ${active ? 'active' : ''}`}
                      title={option.label}
                      onClick={() => onUpdateSettings({ accentColor: option.id })}
                    >
                      <span
                        className="accent-dot"
                        style={{ background: active ? 'var(--accent-contrast, #ffffff)' : option.swatch }}
                      >
                        {active && <Check size={13} color={option.swatch} />}
                      </span>
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-title">
                <span>Display Size</span>
                <span style={{ fontWeight: 500 }}>
                  {typeof settings.uiScale === 'number' ? settings.uiScale : 100}%
                </span>
              </div>
              <input
                type="range"
                min={80}
                max={140}
                step={5}
                className="setting-slider"
                aria-label="Display size"
                value={typeof settings.uiScale === 'number' ? settings.uiScale : 100}
                style={{
                  ['--range-pct' as string]: `${(((typeof settings.uiScale === 'number' ? settings.uiScale : 100) - 80) / 60) * 100}%`,
                }}
                onChange={(e) => onUpdateSettings({ uiScale: Number(e.target.value) })}
              />
            </div>

            <div className="section-card">
              <div className="section-card-title">
                <span>Text Size</span>
                <span style={{ fontWeight: 500 }}>
                  {typeof settings.textScale === 'number' ? settings.textScale : 100}%
                </span>
              </div>
              <input
                type="range"
                min={80}
                max={140}
                step={5}
                className="setting-slider"
                aria-label="Text size"
                value={typeof settings.textScale === 'number' ? settings.textScale : 100}
                style={{
                  ['--range-pct' as string]: `${(((typeof settings.textScale === 'number' ? settings.textScale : 100) - 80) / 60) * 100}%`,
                }}
                onChange={(e) => onUpdateSettings({ textScale: Number(e.target.value) })}
              />
            </div>

            <div className="section-card">
              <div className="section-card-title">Message Bubble Size</div>
              <div className="choice-row bubble-size-row">
                {FONT_SIZE_OPTIONS.map((option) => {
                  const active = (settings.chatFontSize || 'comfortable') === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`choice-pill ${active ? 'active' : ''}`}
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ chatFontSize: option.id })}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div className="bubble-size-note">Overrides Text Size for chat message bubbles.</div>
              <div className="font-preview-bubble">Preview message bubble</div>
            </div>

            <div className="section-card">
              <div className="toggle-row" style={{ padding: 0 }}>
                <div className="toggle-title">Show full reply</div>
                <button
                  type="button"
                  className={`switch ${settings.showFullReply ? 'on' : ''}`}
                  aria-label="Show full reply"
                  onClick={() =>
                    onUpdateSettings({ showFullReply: !settings.showFullReply })
                  }
                />
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-title">
                <span>Chat Wallpaper</span>
                {settings.wallpaper && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onUpdateSettings({ wallpaper: '' })}
                  >
                    Reset
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {WALLPAPER_PRESETS.map((wp) => (
                  <button
                    key={wp.id}
                    type="button"
                    title={wp.label}
                    className={`wallpaper-swatch ${(settings.wallpaper || '') === wp.value ? 'active' : ''}`}
                    style={{ background: wp.value || 'var(--bg-chat)' }}
                    onClick={() => onUpdateSettings({ wallpaper: wp.value })}
                  />
                ))}
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={13} /> Upload Image
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const dataUrl = await resizeImageToDataUrl(
                        file,
                        1080,
                        'image/jpeg',
                        0.78,
                      ).catch(() => undefined);
                      if (dataUrl) onUpdateSettings({ wallpaper: dataUrl });
                    }}
                  />
                </label>
              </div>
              <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
                <label>
                  <span>Photo dimming</span>
                  <span style={{ fontWeight: 500 }}>
                    {typeof settings.wallpaperDim === 'number' ? settings.wallpaperDim : 32}%
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={70}
                  step={2}
                  className="setting-slider"
                  value={typeof settings.wallpaperDim === 'number' ? settings.wallpaperDim : 32}
                  style={{
                    ['--range-pct' as string]: `${((typeof settings.wallpaperDim === 'number' ? settings.wallpaperDim : 32) / 70) * 100}%`,
                  }}
                  onChange={(e) => onUpdateSettings({ wallpaperDim: Number(e.target.value) })}
                />
              </div>
            </div>
          </>
        )}

        {section === 'notifications' && (
          <>
            <div className="section-card">
              <div className="section-card-title">
                <span>Browser &amp; App Notifications</span>
                <span
                  className={`pill-tag ${
                    notifPermission === 'granted'
                      ? 'green'
                      : notifPermission === 'denied'
                        ? 'danger'
                        : ''
                  }`}
                >
                  {notifPermission === 'granted'
                    ? 'Allowed'
                    : notifPermission === 'denied'
                      ? 'Blocked'
                      : notifPermission === 'unsupported'
                        ? 'Unavailable'
                        : 'Not enabled'}
                </span>
              </div>
              {notifPermission === 'unsupported' ? (
                <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  This browser or WebView does not expose system notifications. In-app banners and
                  the notification sound still work while the app is open.
                </p>
              ) : notifPermission === 'denied' ? (
                <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Notifications are blocked for this site. Allow them in your browser or app
                  settings, then check the permission again.
                </p>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {notifPermission !== 'granted' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleEnableNotifications()}
                    >
                      Enable notifications
                    </button>
                  )}
                  {notifPermission === 'granted' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleTestNotification()}
                    >
                      <Bell size={13} /> Send test notification
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setNotifPermission(getBrowserNotificationPermission())}
                  >
                    <RefreshCw size={13} /> Check permission
                  </button>
                </div>
              )}
            </div>

            <div className="section-card">
              <div className="section-card-title">Alert Preferences</div>
              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Background notifications</div>
                  <div className="toggle-desc">
                    Show system notifications for messages in other chats. Turn off for in-app
                    banners only.
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${settings.notificationsEnabled !== false ? 'on' : ''}`}
                  onClick={async () => {
                    const next = settings.notificationsEnabled === false;
                    onUpdateSettings({ notificationsEnabled: next });
                    if (next && notifPermission === 'default') {
                      await handleEnableNotifications();
                    }
                  }}
                />
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Notification sound and alerts</div>
                  <div className="toggle-desc">
                    Play a soft chime when a message arrives in another chat or while idle.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      unlockAudio();
                      playNotificationChime();
                    }}
                  >
                    <Volume2 size={13} /> Test
                  </button>
                  <button
                    type="button"
                    className={`switch ${settings.behavior.notificationSoundEnabled ? 'on' : ''}`}
                    onClick={() => {
                      unlockAudio();
                      onUpdateSettings({
                        behavior: {
                          ...settings.behavior,
                          notificationSoundEnabled: !settings.behavior.notificationSoundEnabled,
                        },
                      });
                    }}
                  />
                </div>
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Do Not Disturb</div>
                  <div className="toggle-desc">
                    Pause Living World, background nudges, chimes and notifications until you turn
                    it back on.
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${settings.doNotDisturb ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      doNotDisturb: !settings.doNotDisturb,
                      ...(!settings.doNotDisturb ? { livelyMode: false } : {}),
                    })
                  }
                />
              </div>
            </div>

          </>
        )}

        {section === 'connection' && (
          <>
            <div className="section-card">
              <div className="section-card-title">
                <span>AI Connection</span>
                <span className={`pill-tag ${koboldStatus.online ? 'green' : ''}`}>
                  {koboldStatus.online ? <Wifi size={12} /> : <WifiOff size={12} />}
                  {koboldStatus.online ? 'Online' : 'Offline'}
                </span>
              </div>

              <div className="field">
                <label>API Presets</label>
                <div className="api-preset-row">
                  <Dropdown
                    value={activeApiPreset?.id || apiPresets[0]?.id || ''}
                    options={apiPresets.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={handlePresetChange}
                    placeholder="Select preset"
                    ariaLabel="API preset"
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title="Save preset"
                    aria-label="Save preset"
                    onClick={() => void handleSavePreset()}
                  >
                    <FloppyDisk size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="Delete preset"
                    aria-label="Delete preset"
                    disabled={apiPresets.length <= 1}
                    onClick={handleDeletePreset}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Source</label>
                <div className="choice-row">
                  {(['local', 'api'] as const).map((modeOption) => (
                    <button
                      key={modeOption}
                      type="button"
                      className={`choice-pill ${connectionMode === modeOption ? 'active' : ''}`}
                      onClick={() => handleModeChange(modeOption)}
                    >
                      {modeOption === 'local' ? 'Local' : 'API'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label>Provider</label>
                <Dropdown
                  value={providerValue}
                  options={providerOptions}
                  onChange={handleProviderChange}
                  placeholder="Select provider"
                  ariaLabel="Provider"
                />
              </div>

              <div className="field">
                <label>Base URL</label>
                <div className="input-with-btn">
                  <input
                    type="text"
                    value={settings.koboldUrl}
                    onChange={(e) => onUpdateSettings({ koboldUrl: e.target.value })}
                    placeholder={currentProvider.url || 'https://api.example.com/v1'}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      onTestKobold(true);
                      void refreshModels();
                    }}
                  >
                    <RefreshCw size={14} /> Test
                  </button>
                </div>
              </div>

              <div className="field">
                <label>API Key</label>
                <input
                  type="password"
                  value={settings.apiKey || ''}
                  onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                  placeholder={currentProvider.keyHint || 'Optional'}
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Model</label>
                  <div className="input-with-btn">
                    <Dropdown
                      value={modelValue}
                      options={modelDropdownOptions}
                      onChange={(next) => onUpdateSettings({ modelName: next })}
                      placeholder="Auto"
                      ariaLabel="Model"
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      title="Refresh models"
                      aria-label="Refresh models"
                      onClick={() => void refreshModels(true)}
                      disabled={loadingModels}
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                  <span className="field-hint">
                    {loadingModels
                      ? 'Loading models…'
                      : modelOptions.length > 0
                        ? `${modelOptions.length} models available`
                        : 'No model list loaded'}
                  </span>
                </div>
                <div className="field">
                  <label>Manual model</label>
                  <input
                    type="text"
                    value={settings.modelName || ''}
                    onChange={(e) => onUpdateSettings({ modelName: e.target.value })}
                    placeholder="Optional"
                  />
                </div>
              </div>

              {!koboldStatus.online && koboldStatus.error && (
                <div className="inline-error" style={{ marginTop: 8 }}>
                  <span className="inline-error-label">Last error</span>
                  <span className="inline-error-text">{koboldStatus.error}</span>
                </div>
              )}

              <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
                <label>Custom TTS URL</label>
                <div className="input-with-btn">
                  <input
                    type="text"
                    value={settings.ttsUrl || ''}
                    onChange={(e) => onUpdateSettings({ ttsUrl: e.target.value })}
                    placeholder="Blank = built-in Edge Neural TTS"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setTtsTestStatus({ kind: 'ok', text: 'Playing test voice…' });
                      playNeuralVoice({
                        customTtsUrl: settings.ttsUrl?.trim() || '',
                        text: 'Hey! Neural voice messages are working and sounding super natural.',
                        voice: DEFAULT_EDGE_VOICE,
                        onEnd: () => setTtsTestStatus({ kind: 'ok', text: 'Test voice finished.' }),
                        onError: (msg) =>
                          setTtsTestStatus({ kind: 'error', text: msg || 'Voice test failed.' }),
                      });
                    }}
                  >
                    <Volume2 size={14} /> Test
                  </button>
                </div>
                {ttsTestStatus && (
                  <span
                    className="field-hint"
                    style={{
                      color:
                        ttsTestStatus.kind === 'error' ? 'var(--danger)' : 'var(--text-secondary)',
                    }}
                  >
                    {ttsTestStatus.text}
                  </span>
                )}
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-title">
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Smartphone size={16} color="var(--wechat-green)" /> Open on Phone (LAN)
                </span>
              </div>
              <p style={{ fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-secondary)', marginBottom: 10 }}>
                Same Wi-Fi network as this device.
              </p>
              {lanUrls.length === 0 ? (
                <p style={{ fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                  No LAN address detected.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {lanUrls.map((url) => (
                    <div
                      key={url}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderRadius: 8,
                        background: 'var(--bg-elevated)',
                      }}
                    >
                      <code style={{ fontSize: 'calc(13px * var(--font-scale, 1))' }}>{url}</code>
                      <button className="btn btn-secondary btn-sm" onClick={() => copyText(url)}>
                        {copiedUrl === url ? <Check size={14} /> : <Copy size={14} />}
                        {copiedUrl === url ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {section === 'samplers' && activePreset && (
          <div className="section-card">
            <div className="section-card-title">
              <span>Sampler Presets</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secondary btn-sm" onClick={addPreset}>
                  <Plus size={14} /> Duplicate
                </button>
                {settings.presets.length > 1 && (
                  <button className="btn btn-danger btn-sm" onClick={deleteActivePreset}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Active Preset</label>
                <Dropdown
                  value={settings.activePresetId}
                  options={settings.presets.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(presetId) => onUpdateSettings({ activePresetId: presetId })}
                  ariaLabel="Active sampler preset"
                />
              </div>
              <div className="field">
                <label>Preset Name</label>
                <input
                  type="text"
                  value={activePreset.name}
                  onChange={(e) => updateActivePreset({ name: e.target.value })}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>
                  Temperature <span>{activePreset.temperature}</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="2"
                  value={activePreset.temperature}
                  onChange={(e) =>
                    updateActivePreset({ temperature: parseFloat(e.target.value) || 0 })
                  }
                />
              </div>
              <div className="field">
                <label>
                  Top P <span>{activePreset.top_p}</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="1"
                  value={activePreset.top_p}
                  onChange={(e) => updateActivePreset({ top_p: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div className="field">
                <label>
                  Min P <span>{activePreset.min_p}</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="1"
                  value={activePreset.min_p}
                  onChange={(e) => updateActivePreset({ min_p: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div className="field">
                <label>
                  Top K <span>{activePreset.top_k}</span>
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="200"
                  value={activePreset.top_k}
                  onChange={(e) => updateActivePreset({ top_k: parseInt(e.target.value, 10) || 0 })}
                />
              </div>
              <div className="field">
                <label>
                  Repetition Penalty <span>{activePreset.rep_pen}</span>
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max="1.5"
                  value={activePreset.rep_pen}
                  onChange={(e) => updateActivePreset({ rep_pen: parseFloat(e.target.value) || 1 })}
                />
              </div>
              <div className="field">
                <label>Max Response Tokens</label>
                <input
                  type="number"
                  step="10"
                  min="30"
                  max="1024"
                  value={activePreset.max_tokens}
                  onChange={(e) =>
                    updateActivePreset({ max_tokens: parseInt(e.target.value, 10) || 180 })
                  }
                />
              </div>
              <div className="field">
                <label>History Messages in Context</label>
                <input
                  type="number"
                  step="10"
                  min="4"
                  max="400"
                  value={activePreset.contextMessages}
                  onChange={(e) =>
                    updateActivePreset({ contextMessages: parseInt(e.target.value, 10) || 120 })
                  }
                />
              </div>
              <div className="field">
                <label>Stop Sequences (comma-separated)</label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={activePreset.stopSequences.join(', ')}
                  onChange={(e) =>
                    updateActivePreset({
                      stopSequences: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {section === 'behavior' && (
          <div className="section-card">
            <div className="section-card-title">Realism, Pacing & Live Groups</div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Auto-Reply with Debounce</div>
                <div className="toggle-desc">
                  Send multiple texts freely; AI automatically replies after the delay below.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.autoReplyEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      autoReplyEnabled: !settings.behavior.autoReplyEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Allow AI to Reply While You Are Typing</div>
                <div className="toggle-desc">
                  For maximum realism: AI won't artificially freeze its timer just because you
                  started typing another text.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.allowInterruptWhileTyping ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      allowInterruptWhileTyping: !settings.behavior.allowInterruptWhileTyping,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Stream AI Responses (Live Text)</div>
                <div className="toggle-desc">
                  Show each bubble appearing word-by-word in real time as KoboldCpp generates it.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.streamingEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      streamingEnabled: !settings.behavior.streamingEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Typing Sound During Streaming</div>
                <div className="toggle-desc">
                  Play a soft phone-keyboard click sound while tokens stream in.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  title="Test typing sound"
                  onClick={() => {
                    unlockAudio();
                    playTypingTick(0);
                    window.setTimeout(() => playTypingTick(0), 95);
                    window.setTimeout(() => playTypingTick(0), 190);
                  }}
                >
                  <Volume2 size={13} /> Test
                </button>
                <button
                  className={`switch ${settings.behavior.typingSoundEnabled ? 'on' : ''}`}
                  onClick={() => {
                    unlockAudio();
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        typingSoundEnabled: !settings.behavior.typingSoundEnabled,
                      },
                    });
                  }}
                />
              </div>
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">AI Emoji Reactions</div>
                <div className="toggle-desc">
                  Allow characters to react with emojis (❤️, 😂, 🔥) to your messages.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.aiEmojiReactionsEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      aiEmojiReactionsEnabled: !settings.behavior.aiEmojiReactionsEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">WeChat Voice Notes &amp; Photo Cards</div>
                <div className="toggle-desc">
                  Allow characters to send playable TTS voice messages and photo cards.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.richMediaEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      richMediaEnabled: !settings.behavior.richMediaEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Multimodal Photo Vision (KoboldCpp mmproj)</div>
                <div className="toggle-desc">
                  Enable ONLY if you loaded a vision mmproj file in KoboldCpp. If your model has no
                  mmproj, turn this OFF so image data isn&apos;t dumped as raw text into the prompt.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.visionEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      visionEnabled: !settings.behavior.visionEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Live Character Status &amp; Mood Tracking</div>
                <div className="toggle-desc">
                  Characters track and update their emotional mood and header status during chats.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.dynamicStatusEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      dynamicStatusEnabled: !settings.behavior.dynamicStatusEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Living World (Autonomous Activity)</div>
                <div className="toggle-desc">
                  Characters can spontaneously text you out of the blue or start short group chats
                  on their own based on real-world time of day &amp; mood.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onTriggerLivingWorld}
                  title="Trigger a spontaneous DM or group chatter right now"
                >
                  Trigger Now
                </button>
                <button
                  className={`switch ${settings.behavior.livingWorldEnabled ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        livingWorldEnabled: !settings.behavior.livingWorldEnabled,
                      },
                    })
                  }
                />
              </div>
            </div>

            {settings.behavior.livingWorldEnabled && (
              <>
                <div className="toggle-row">
                  <div>
                    <div className="toggle-title">Living World: Spontaneous DMs</div>
                    <div className="toggle-desc">
                      Characters can randomly message you privately during the day.
                    </div>
                  </div>
                  <button
                    className={`switch ${settings.behavior.livingWorldAllowSpontaneousDm ? 'on' : ''}`}
                    onClick={() =>
                      onUpdateSettings({
                        behavior: {
                          ...settings.behavior,
                          livingWorldAllowSpontaneousDm:
                            !settings.behavior.livingWorldAllowSpontaneousDm,
                        },
                      })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <div>
                    <div className="toggle-title">Living World: Autonomous Group Chatter</div>
                    <div className="toggle-desc">
                      Group members can start short conversations with each other even when you are
                      quiet.
                    </div>
                  </div>
                  <button
                    className={`switch ${settings.behavior.livingWorldAllowGroupChatter ? 'on' : ''}`}
                    onClick={() =>
                      onUpdateSettings({
                        behavior: {
                          ...settings.behavior,
                          livingWorldAllowGroupChatter:
                            !settings.behavior.livingWorldAllowGroupChatter,
                        },
                      })
                    }
                  />
                </div>
              </>
            )}

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Realistic Typing Delay Between Bubbles</div>
                <div className="toggle-desc">
                  Deliver multi-bubble responses one-by-one with a live "typing..." indicator.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.realisticTypingDelay ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      realisticTypingDelay: !settings.behavior.realisticTypingDelay,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">React to Your Silence / Delay (Idle Nudge)</div>
                <div className="toggle-desc">
                  If you don't reply after the timer below, the character may follow up naturally.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.idleReactionEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      idleReactionEnabled: !settings.behavior.idleReactionEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Allow Background Chats to Message You When Idle</div>
                <div className="toggle-desc">
                  Characters from other recent chats can text you (with a notification banner) while
                  you're busy in a different chat.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.idleBackgroundChats ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      idleBackgroundChats: !settings.behavior.idleBackgroundChats,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">React to Your Emoji Reactions</div>
                <div className="toggle-desc">
                  When you react to a message with an emoji (❤️, 😂, etc.), the character can notice
                  and reply naturally to it.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.reactToEmojiEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      reactToEmojiEnabled: !settings.behavior.reactToEmojiEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Cross-Chat Memory (DM ↔ Group)</div>
                <div className="toggle-desc">
                  Characters remember recent messages from their other chats with you (e.g. bringing
                  up something from your private DM inside a group, or vice versa).
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.crossChatAwarenessEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      crossChatAwarenessEnabled: !settings.behavior.crossChatAwarenessEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Allow Characters to Create Group Chats</div>
                <div className="toggle-desc">
                  Characters can autonomously start a new group chat with other contacts when it
                  fits the conversation.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.allowAiCreateGroup ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      allowAiCreateGroup: !settings.behavior.allowAiCreateGroup,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Allow Private Side-DMs from Groups</div>
                <div className="toggle-desc">
                  While in a group chat, a character can secretly text you in your private DM on the
                  side.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.allowAiSideDm ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      allowAiSideDm: !settings.behavior.allowAiSideDm,
                    },
                  })
                }
              />
            </div>

            <div className="toggle-row">
              <div>
                <div className="toggle-title">Auto-Summarize Long-Term Memory</div>
                <div className="toggle-desc">
                  Periodically consolidates older messages into rich bullet-point chat memory so
                  characters remember important details over long conversations.
                </div>
              </div>
              <button
                className={`switch ${settings.behavior.autoSummarizeEnabled ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    behavior: {
                      ...settings.behavior,
                      autoSummarizeEnabled: !settings.behavior.autoSummarizeEnabled,
                    },
                  })
                }
              />
            </div>

            <div className="grid-2" style={{ marginTop: 14 }}>
              <div className="field">
                <label>Auto-Reply Delay (ms)</label>
                <input
                  type="number"
                  step="200"
                  min="400"
                  max="15000"
                  value={settings.behavior.autoReplyDelayMs}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        autoReplyDelayMs: parseInt(e.target.value, 10) || 2000,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Default Live Group Max Turns</label>
                <input
                  type="number"
                  min="1"
                  max="6"
                  value={settings.behavior.defaultGroupMaxTurns}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        defaultGroupMaxTurns: parseInt(e.target.value, 10) || 3,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Bubble Typing Min Delay (ms)</label>
                <input
                  type="number"
                  step="100"
                  min="200"
                  max="5000"
                  value={settings.behavior.bubbleDelayMinMs}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        bubbleDelayMinMs: parseInt(e.target.value, 10) || 700,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Bubble Typing Max Delay (ms)</label>
                <input
                  type="number"
                  step="100"
                  min="300"
                  max="8000"
                  value={settings.behavior.bubbleDelayMaxMs}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        bubbleDelayMaxMs: parseInt(e.target.value, 10) || 2000,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Idle Reaction Timer (seconds)</label>
                <input
                  type="number"
                  min="10"
                  max="3600"
                  value={settings.behavior.idleReactionSeconds}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        idleReactionSeconds: parseInt(e.target.value, 10) || 45,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Max Autonomous Messages per Window</label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={settings.behavior.idleMaxNudges}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        idleMaxNudges: Math.min(10, Math.max(1, parseInt(e.target.value, 10) || 2)),
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Autonomous Cap Window (hours)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  value={settings.behavior.autonomousWindowHours ?? 2}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        autonomousWindowHours: Math.max(
                          0.5,
                          parseFloat(e.target.value) || 2,
                        ),
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Cross-Chat Messages per Related Chat</label>
                <input
                  type="number"
                  min="2"
                  max="20"
                  value={settings.behavior.crossChatMaxMessages}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        crossChatMaxMessages: parseInt(e.target.value, 10) || 6,
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Auto-Summarize Every (new messages)</label>
                <input
                  type="number"
                  min="10"
                  max="120"
                  value={settings.behavior.autoSummarizeEvery}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        autoSummarizeEvery: Math.max(10, parseInt(e.target.value, 10) || 24),
                      },
                    })
                  }
                />
              </div>
              <div className="field">
                <label>Living World Interval (minutes, ±25% jitter)</label>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={settings.behavior.livingWorldIntervalMinutes}
                  onChange={(e) =>
                    onUpdateSettings({
                      behavior: {
                        ...settings.behavior,
                        livingWorldIntervalMinutes: Math.max(
                          1,
                          parseInt(e.target.value, 10) || 4,
                        ),
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {section === 'world' && (
          <div className="section-card">
            <div className="section-card-title">
              <span>Shared World Info / Lorebook ({state.lorebook.length})</span>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const next: LoreEntry = {
                    id: createId('lore'),
                    title: 'New Fact / Location',
                    keywords: [],
                    content: '',
                    enabled: true,
                    characterIds: [],
                    createdAt: Date.now(),
                  };
                  onSaveLorebook([next, ...state.lorebook]);
                }}
              >
                <Plus size={14} /> Add Entry
              </button>
            </div>
            <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)', marginBottom: 12 }}>
              Entries are matched on whole words in the last 4 messages (max 3 entries injected per
              turn to keep context lean). Restrict an entry to specific characters if it&apos;s a
              shared secret.
            </p>

            {state.lorebook.length === 0 ? (
              <p style={{ fontSize: 'calc(13px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                No World Info entries yet. Add places, shared history, or facts that multiple
                characters should remember when mentioned.
              </p>
            ) : (
              state.lorebook.map((entry) => (
                <div key={entry.id} className="sub-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <input
                      type="text"
                      className="text-input compact lore-title-input"
                      value={entry.title}
                      onChange={(e) =>
                        onSaveLorebook(
                          state.lorebook.map((x) =>
                            x.id === entry.id ? { ...x, title: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <button
                      className={`switch ${entry.enabled ? 'on' : ''}`}
                      onClick={() =>
                        onSaveLorebook(
                          state.lorebook.map((x) =>
                            x.id === entry.id ? { ...x, enabled: !x.enabled } : x,
                          ),
                        )
                      }
                    />
                    <button
                      className="icon-btn danger"
                      title="Delete entry"
                      onClick={() =>
                        onSaveLorebook(state.lorebook.filter((x) => x.id !== entry.id))
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="field">
                    <label>Trigger Keywords (comma-separated, whole-word match)</label>
                    <input
                      type="text"
                      placeholder="e.g. apartment, cafe, cat, Friday"
                      value={entry.keywords.join(', ')}
                      onChange={(e) =>
                        onSaveLorebook(
                          state.lorebook.map((x) =>
                            x.id === entry.id
                              ? {
                                  ...x,
                                  keywords: e.target.value
                                    .split(',')
                                    .map((k) => k.trim())
                                    .filter(Boolean),
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </div>

                  <div className="field">
                    <label>Fact / Lore Content</label>
                    <textarea
                      style={{ minHeight: 64 }}
                      placeholder="Concise fact injected when a keyword appears..."
                      value={entry.content}
                      onChange={(e) =>
                        onSaveLorebook(
                          state.lorebook.map((x) =>
                            x.id === entry.id ? { ...x, content: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </div>

                  {state.characters.length > 0 && (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>
                        Who knows this? ({entry.characterIds?.length ? `${entry.characterIds.length} selected` : 'Everyone'})
                      </label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {state.characters.map((ch) => {
                          const selected = Boolean(entry.characterIds?.includes(ch.id));
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
                              onClick={() => {
                                const curIds = entry.characterIds || [];
                                const nextIds = selected
                                  ? curIds.filter((id) => id !== ch.id)
                                  : [...curIds, ch.id];
                                onSaveLorebook(
                                  state.lorebook.map((x) =>
                                    x.id === entry.id ? { ...x, characterIds: nextIds } : x,
                                  ),
                                );
                              }}
                            >
                              {ch.alias || ch.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {section === 'stickers' && (
          <div className="section-card">
            <div className="section-card-title">
              <span>Custom Stickers ({state.stickers.length})</span>
              <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Upload Stickers
                <input
                  type="file"
                  accept="image/png,image/webp,image/gif,image/jpeg"
                  multiple
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (!files) return;
                    const added: StickerItem[] = [];
                    for (const file of Array.from(files)) {
                      const dataUrl = await resizeImageToDataUrl(
                        file,
                        160,
                        'image/webp',
                        0.85,
                      ).catch(() => undefined);
                      if (dataUrl) {
                        const slug =
                          file.name
                            .replace(/\.[^.]+$/, '')
                            .replace(/[^a-zA-Z0-9_-]+/g, '_')
                            .toLowerCase()
                            .slice(0, 28) || 'sticker';
                        added.push({
                          id: createId('stk'),
                          name: slug,
                          dataUrl,
                          createdAt: Date.now(),
                        });
                      }
                    }
                    if (added.length > 0) {
                      onSaveStickers([...added, ...state.stickers]);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)', marginBottom: 12 }}>
              Give each sticker a clear short name (e.g. <code>blush</code>, <code>laugh</code>,{' '}
              <code>angry_cat</code>) so both you and characters can send them in chat.
            </p>
            {state.stickers.length === 0 ? (
              <p style={{ fontSize: 'calc(13px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                No stickers uploaded yet.
              </p>
            ) : (
              <div className="sticker-manage-grid">
                {state.stickers.map((stk) => (
                  <div key={stk.id} className="sticker-manage-card">
                    <img
                      src={stk.dataUrl}
                      alt={stk.name}
                      style={{ width: 68, height: 68, objectFit: 'contain' }}
                    />
                    <input
                      type="text"
                      className="text-input compact sticker-name-input"
                      value={stk.name}
                      onChange={(e) =>
                        onSaveStickers(
                          state.stickers.map((x) =>
                            x.id === stk.id ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                    <button
                      className="btn btn-danger btn-sm"
                      style={{ width: '100%' }}
                      onClick={() =>
                        onSaveStickers(state.stickers.filter((x) => x.id !== stk.id))
                      }
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'prompts' && (
          <div className="section-card">
            <div className="section-card-title">
              <span>Prompt Templates</span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  void askConfirm('Reset all prompt templates to default?', {
                    title: 'Reset Prompt Templates',
                    confirmLabel: 'Reset Defaults',
                    danger: true,
                  }).then((ok) => {
                    if (ok) {
                      onUpdateSettings({ prompts: { ...DEFAULT_PROMPTS } });
                    }
                  });
                }}
              >
                <RotateCcw size={13} /> Reset Defaults
              </button>
            </div>

            <details className="macros-details">
              <summary>Available macros</summary>
              <div className="macros-list">
                {[
                  'char',
                  'user',
                  'persona',
                  'description',
                  'personality',
                  'scenario',
                  'texting_notes',
                  'chat_scenario',
                  'chat_memory',
                  'first_mes',
                  'chat_title',
                  'members',
                  'idle_time',
                  'last_message',
                  'bubble_delimiter',
                  'reaction_emoji',
                  'reacted_message',
                  'cross_chat_context',
                  'available_contacts',
                  'existing_groups',
                  'card_system_prompt',
                  'mes_example',
                  'current_time',
                  'time_since_last_msg',
                  'mood',
                  'status',
                ].map((macro) => (
                  <code key={macro}>{`{{${macro}}}`}</code>
                ))}
              </div>
            </details>

            <div className="field">
              <label>1-on-1 WeChat System Prompt</label>
              <textarea
                style={{ minHeight: 165, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.wechatSystemPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, wechatSystemPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Bubble Split Delimiter</label>
                <input
                  type="text"
                  value={settings.prompts.bubbleDelimiter}
                  onChange={(e) =>
                    onUpdateSettings({
                      prompts: { ...settings.prompts, bubbleDelimiter: e.target.value },
                    })
                  }
                />
              </div>
              <div className="toggle-row" style={{ borderBottom: 'none', paddingTop: 18 }}>
                <div>
                  <div className="toggle-title">Auto-strip *asterisks*</div>
                  <div className="toggle-desc">Remove *action* text if model slips</div>
                </div>
                <button
                  className={`switch ${settings.prompts.stripRoleplayAsterisks ? 'on' : ''}`}
                  onClick={() =>
                    onUpdateSettings({
                      prompts: {
                        ...settings.prompts,
                        stripRoleplayAsterisks: !settings.prompts.stripRoleplayAsterisks,
                      },
                    })
                  }
                />
              </div>
            </div>

            <div className="field">
              <label>Multi-Bubble Split Instruction</label>
              <textarea
                style={{ minHeight: 72, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.bubbleSplitInstruction}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, bubbleSplitInstruction: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>First Message Adapter Prompt (used when generating opener from card's first_mes)</label>
              <textarea
                style={{ minHeight: 100, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.firstMesAdapterPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, firstMesAdapterPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>Idle / Silence Reaction Prompt</label>
              <textarea
                style={{ minHeight: 80, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.idleReactionPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, idleReactionPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>Emoji Reaction Prompt (when you react with an emoji to a message)</label>
              <textarea
                style={{ minHeight: 80, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.emojiReactionPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, emojiReactionPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>Group Chat System Prompt</label>
              <textarea
                style={{ minHeight: 155, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.groupSystemPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, groupSystemPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>AI Create Group Instruction</label>
              <textarea
                style={{ minHeight: 88, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.aiCreateGroupInstruction}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, aiCreateGroupInstruction: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>AI Private Side-DM Instruction (from Group Chats)</label>
              <textarea
                style={{ minHeight: 88, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.aiSideDmInstruction}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, aiSideDmInstruction: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>
                Rich Phone Features Instruction ([[REACT]], [[VOICE]], [[PHOTO]], [[STATUS]],
                [[MOOD]])
              </label>
              <textarea
                style={{ minHeight: 96, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.aiRichActionsInstruction}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, aiRichActionsInstruction: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>Living World — Spontaneous DM Prompt</label>
              <textarea
                style={{ minHeight: 96, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.livingWorldDmPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, livingWorldDmPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>Living World — Autonomous Group Chatter Prompt</label>
              <textarea
                style={{ minHeight: 92, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.livingWorldGroupPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, livingWorldGroupPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field">
              <label>
                In-Person / Real World System Prompt (used in Office &amp; World rooms — no phone
                texting rules)
              </label>
              <textarea
                style={{ minHeight: 165, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.inPersonSystemPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, inPersonSystemPrompt: e.target.value },
                  })
                }
              />
            </div>

            <div className="field" style={{ marginBottom: localAddon ? 14 : 0 }}>
              <label>
                Long-Term Memory Summary Prompt (uses {"{{chat_memory}}"} &amp;{" "}
                {"{{messages_to_summarize}}"})
              </label>
              <textarea
                style={{ minHeight: 145, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                value={settings.prompts.memorySummaryPrompt}
                onChange={(e) =>
                  onUpdateSettings({
                    prompts: { ...settings.prompts, memorySummaryPrompt: e.target.value },
                  })
                }
              />
            </div>

            {localAddon && (
              <>
                <div className="field">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                    }}
                  >
                    <label style={{ margin: 0 }}>
                      {localAddon.label} — System Prompt (active only when toggled ON)
                    </label>
                    {settings.prompts.customModePrompt && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onUpdateSettings({
                            prompts: { ...settings.prompts, customModePrompt: '' },
                          })
                        }
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                    )}
                  </div>
                  <textarea
                    style={{ minHeight: 125, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                    value={settings.prompts.customModePrompt || localAddon.defaultSystemPrompt}
                    onChange={(e) =>
                      onUpdateSettings({
                        prompts: { ...settings.prompts, customModePrompt: e.target.value },
                      })
                    }
                  />
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                    }}
                  >
                    <label style={{ margin: 0 }}>{localAddon.label} — Recency Nudge</label>
                    {settings.prompts.customModeHint && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onUpdateSettings({
                            prompts: { ...settings.prompts, customModeHint: '' },
                          })
                        }
                      >
                        <RotateCcw size={12} /> Reset
                      </button>
                    )}
                  </div>
                  <textarea
                    style={{ minHeight: 70, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                    value={settings.prompts.customModeHint || localAddon.recencyHint}
                    onChange={(e) =>
                      onUpdateSettings({
                        prompts: { ...settings.prompts, customModeHint: e.target.value },
                      })
                    }
                  />
                </div>
              </>
            )}
          </div>
        )}

        {section === 'data' && (
          <div className="section-card">
            <div className="section-card-title">Backup &amp; Storage</div>
            <p style={{ fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-secondary)', marginBottom: 14 }}>
              {state.characters.length} contacts · {state.chats.length} chats · {state.personas.length}{' '}
              personas
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={onExportBackup}>
                <Download size={15} /> Export JSON Backup
              </button>
              <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                <Upload size={15} /> Import JSON Backup
                <input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportBackup(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <details
              style={{
                marginTop: 22,
                paddingTop: 14,
              }}
              onToggle={(e) => {
                if (!(e.currentTarget as HTMLDetailsElement).open) {
                  setConfirmResetAll(false);
                }
              }}
            >
              <summary
                style={{
                  fontSize: 'calc(12px * var(--font-scale, 1))',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                Advanced Reset
              </summary>
              <div
                style={{
                  marginTop: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)', margin: 0 }}>
                  Clear all messages &amp; memory across every current chat ({state.chats.length}).
                  Contacts, personas, stickers, and settings stay intact.
                </p>
                {!confirmResetAll ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={state.chats.length === 0}
                    onClick={() => setConfirmResetAll(true)}
                  >
                    <RotateCcw size={14} /> Reset All Chats
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfirmResetAll(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        onResetAllChats();
                        setConfirmResetAll(false);
                      }}
                    >
                      <Trash2 size={14} /> Confirm Reset
                    </button>
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
      {showLogs && <LogsView onClose={() => setShowLogs(false)} />}
    </div>
  );
}
