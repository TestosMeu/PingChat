import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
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
} from 'lucide-react';
import { DEFAULT_PROMPTS } from '../defaults';
import { fetchNetworkInfo } from '../services/storage';
import { DEFAULT_EDGE_VOICE, playNeuralVoice } from '../services/tts';
import { getLocalModeAddon } from '../utils/localAddon';
import type {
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
  playNotificationChime,
  playTypingTick,
  requestBrowserNotificationPermission,
  unlockAudio,
} from '../utils/sound';
import { Avatar } from './Avatar';
import { WALLPAPER_PRESETS } from './ChatWindow';

interface SettingsViewProps {
  state: AppState;
  koboldStatus: { online: boolean; model: string | null };
  onTestKobold: () => void;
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
  | 'connection'
  | 'samplers'
  | 'behavior'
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
  const localAddon = getLocalModeAddon();

  const { settings, personas } = state;
  const activePreset =
    settings.presets.find((p) => p.id === settings.activePresetId) || settings.presets[0];

  useEffect(() => {
    fetchNetworkInfo().then((info) => setLanUrls(info.urls));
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

  const navItems: { id: SettingsSection; label: string }[] = [
    { id: 'profile', label: 'Personas & Theme' },
    { id: 'connection', label: 'KoboldCpp & LAN' },
    { id: 'samplers', label: 'Samplers' },
    { id: 'behavior', label: 'Realism & Timing' },
    { id: 'world', label: 'World Info' },
    { id: 'stickers', label: 'Stickers' },
    { id: 'prompts', label: 'Prompt Templates' },
    { id: 'data', label: 'Backup & Sync' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="panel-header">
        <span className="panel-title">Me & Settings</span>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() =>
            onUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
          }
        >
          {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          {settings.theme === 'dark' ? 'Light' : 'Dark'}
        </button>
      </div>

      {/* Horizontal pill tabs so it works identically on mobile and desktop */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          padding: '10px 14px',
          overflowX: 'auto',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-sidebar)',
          flexShrink: 0,
        }}
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`btn btn-sm ${section === item.id ? 'btn-primary' : 'btn-secondary'}`}
            style={{ whiteSpace: 'nowrap' }}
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
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
                Choose your default persona here. You can also override the persona per chat inside
                chat details.
              </p>

              {personas.map((persona) => {
                const isActive = persona.id === settings.activePersonaId;
                return (
                  <div
                    key={persona.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: `1px solid ${isActive ? 'var(--wechat-green)' : 'var(--border-subtle)'}`,
                      background: 'var(--bg-elevated)',
                      marginBottom: 10,
                    }}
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
            <div className="section-card">
              <div className="section-card-title">
                <span>Global Chat Wallpaper</span>
                {settings.wallpaper && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onUpdateSettings({ wallpaper: '' })}
                  >
                    Reset
                  </button>
                )}
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Default background for all chats (can also be overridden per chat in Chat Info).
              </p>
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
            </div>
          </>
        )}

        {section === 'connection' && (
          <>
            <div className="section-card">
              <div className="section-card-title">
                <span>LLM Connection (KoboldCpp / OpenAI-Compatible)</span>
                <span className={`pill-tag ${koboldStatus.online ? 'green' : ''}`}>
                  {koboldStatus.online ? <Wifi size={12} /> : <WifiOff size={12} />}
                  {koboldStatus.online ? 'Online' : 'Offline'}
                </span>
              </div>

              <div className="field">
                <label>Base API URL (KoboldCpp, Ollama, LM Studio, llama.cpp, OpenRouter)</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={settings.koboldUrl}
                    onChange={(e) => onUpdateSettings({ koboldUrl: e.target.value })}
                    placeholder="/kobold"
                  />
                  <button className="btn btn-secondary" onClick={onTestKobold}>
                    <RefreshCw size={14} /> Test
                  </button>
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Keep <code>/kobold</code> to route through Vite proxy to{' '}
                  <code>http://127.0.0.1:5001</code> (works from both PC and mobile on LAN without
                  CORS), or enter any OpenAI-compatible base URL (e.g.{' '}
                  <code>http://localhost:11434</code>, <code>http://localhost:1234</code>,{' '}
                  <code>https://openrouter.ai/api/v1</code>).
                </span>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Model Name (optional)</label>
                  <input
                    type="text"
                    value={settings.modelName || ''}
                    onChange={(e) => onUpdateSettings({ modelName: e.target.value })}
                    placeholder="Blank = KoboldCpp default (e.g. llama3, deepseek-chat)"
                  />
                </div>
                <div className="field">
                  <label>API Key (optional)</label>
                  <input
                    type="password"
                    value={settings.apiKey || ''}
                    onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                    placeholder="Leave blank for local KoboldCpp / Ollama"
                    style={{
                      width: '100%',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: '8px 10px',
                      fontSize: 13.5,
                      color: 'var(--text-primary)',
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
                Detected model:{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {koboldStatus.model || 'Not detected'}
                </strong>
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label>
                  Custom OpenAI/Kokoro TTS URL (optional — leave blank for built-in Edge Neural TTS)
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={settings.ttsUrl || ''}
                    onChange={(e) => onUpdateSettings({ ttsUrl: e.target.value })}
                    placeholder="Blank = Built-in Edge Neural TTS (recommended)"
                  />
                  <button
                    className="btn btn-secondary"
                    onClick={() =>
                      playNeuralVoice({
                        customTtsUrl: settings.ttsUrl?.trim() || '',
                        text: 'Hey! Neural voice messages are working and sounding super natural.',
                        voice: DEFAULT_EDGE_VOICE,
                        onError: (msg) => alert(msg),
                      })
                    }
                  >
                    <Volume2 size={14} /> Test TTS
                  </button>
                </div>
              </div>
            </div>

            <div className="section-card">
              <div className="section-card-title">
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Smartphone size={16} color="var(--wechat-green)" /> Open on Your Phone (LAN)
                </span>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Connect your phone to the same Wi-Fi network as this PC and open one of the URLs
                below. All chats, cards, and settings sync automatically via the PC's{' '}
                <code>data/state.json</code>.
              </p>
              {lanUrls.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  No LAN IP detected (or not running via Vite dev server).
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
                      <code style={{ fontSize: 13 }}>{url}</code>
                      <button className="btn btn-secondary btn-sm" onClick={() => copyText(url)}>
                        {copiedUrl === url ? <Check size={14} /> : <Copy size={14} />}
                        {copiedUrl === url ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="section-card">
              <div className="section-card-title">
                <span>Global Chat Wallpaper</span>
                {settings.wallpaper && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => onUpdateSettings({ wallpaper: '' })}
                  >
                    Reset
                  </button>
                )}
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10 }}>
                Default background for all chats (can also be overridden per chat in Chat Info).
              </p>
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
                <select
                  value={settings.activePresetId}
                  onChange={(e) => onUpdateSettings({ activePresetId: e.target.value })}
                >
                  {settings.presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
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
                <div className="toggle-title">Notification Sound (&quot;Plim&quot;) &amp; Alerts</div>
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
                    requestBrowserNotificationPermission();
                  }}
                >
                  <Volume2 size={13} /> Test
                </button>
                <button
                  className={`switch ${settings.behavior.notificationSoundEnabled ? 'on' : ''}`}
                  onClick={() => {
                    unlockAudio();
                    requestBrowserNotificationPermission();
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
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Entries are matched on whole words in the last 4 messages (max 3 entries injected per
              turn to keep context lean). Restrict an entry to specific characters if it&apos;s a
              shared secret.
            </p>

            {state.lorebook.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No World Info entries yet. Add places, shared history, or facts that multiple
                characters should remember when mentioned.
              </p>
            ) : (
              state.lorebook.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: 10,
                  }}
                >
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
                      value={entry.title}
                      onChange={(e) =>
                        onSaveLorebook(
                          state.lorebook.map((x) =>
                            x.id === entry.id ? { ...x, title: e.target.value } : x,
                          ),
                        )
                      }
                      style={{
                        flex: 1,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '5px 8px',
                        fontWeight: 600,
                      }}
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
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Give each sticker a clear short name (e.g. <code>blush</code>, <code>laugh</code>,{' '}
              <code>angry_cat</code>) so both you and characters can send them in chat.
            </p>
            {state.stickers.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No stickers uploaded yet.
              </p>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
                  gap: 10,
                }}
              >
                {state.stickers.map((stk) => (
                  <div
                    key={stk.id}
                    style={{
                      padding: 8,
                      borderRadius: 10,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <img
                      src={stk.dataUrl}
                      alt={stk.name}
                      style={{ width: 68, height: 68, objectFit: 'contain' }}
                    />
                    <input
                      type="text"
                      value={stk.name}
                      onChange={(e) =>
                        onSaveStickers(
                          state.stickers.map((x) =>
                            x.id === stk.id ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                      style={{
                        width: '100%',
                        fontSize: 11.5,
                        textAlign: 'center',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '3px 6px',
                      }}
                    />
                    <button
                      className="btn btn-danger btn-sm"
                      style={{ width: '100%', padding: '3px 6px', fontSize: 11 }}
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
              <span>Prompt Templates (Full Control)</span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  if (confirm('Reset all prompt templates to default?')) {
                    onUpdateSettings({ prompts: { ...DEFAULT_PROMPTS } });
                  }
                }}
              >
                <RotateCcw size={13} /> Reset Defaults
              </button>
            </div>

            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Available macros: <code>{"{{char}}"}</code>, <code>{"{{user}}"}</code>,{' '}
              <code>{"{{persona}}"}</code>, <code>{"{{description}}"}</code>,{' '}
              <code>{"{{personality}}"}</code>, <code>{"{{scenario}}"}</code>,{' '}
              <code>{"{{texting_notes}}"}</code>, <code>{"{{chat_scenario}}"}</code>,{' '}
              <code>{"{{chat_memory}}"}</code>, <code>{"{{first_mes}}"}</code>,{' '}
              <code>{"{{chat_title}}"}</code>, <code>{"{{members}}"}</code>,{' '}
              <code>{"{{idle_time}}"}</code>, <code>{"{{last_message}}"}</code>,{' '}
              <code>{"{{bubble_delimiter}}"}</code>,{' '}
              <code>{"{{reaction_emoji}}"}</code>, <code>{"{{reacted_message}}"}</code>,{' '}
              <code>{"{{cross_chat_context}}"}</code>, <code>{"{{available_contacts}}"}</code>,{' '}
              <code>{"{{existing_groups}}"}</code>, <code>{"{{card_system_prompt}}"}</code>,{' '}
              <code>{"{{mes_example}}"}</code>, <code>{"{{current_time}}"}</code>,{' '}
              <code>{"{{time_since_last_msg}}"}</code>, <code>{"{{mood}}"}</code>,{' '}
              <code>{"{{status}}"}</code>.
            </p>

            <div className="field">
              <label>1-on-1 WeChat System Prompt</label>
              <textarea
                style={{ minHeight: 165, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 72, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 100, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 80, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 80, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 155, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 88, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 88, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 96, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 96, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 92, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 165, fontFamily: 'monospace', fontSize: 12 }}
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
                style={{ minHeight: 145, fontFamily: 'monospace', fontSize: 12 }}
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
                    style={{ minHeight: 125, fontFamily: 'monospace', fontSize: 12 }}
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
                    style={{ minHeight: 70, fontFamily: 'monospace', fontSize: 12 }}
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
            <div className="section-card-title">Local Shared Storage & Backup</div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
              Your contacts ({state.characters.length}), chats ({state.chats.length}), personas (
              {state.personas.length}), and settings are automatically saved to{' '}
              <code>data/state.json</code> on your PC so both desktop and mobile browsers stay in
              sync.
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
                borderTop: '1px solid var(--border-subtle)',
              }}
              onToggle={(e) => {
                if (!(e.currentTarget as HTMLDetailsElement).open) {
                  setConfirmResetAll(false);
                }
              }}
            >
              <summary
                style={{
                  fontSize: 12,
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
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: 0 }}>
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
    </div>
  );
}
