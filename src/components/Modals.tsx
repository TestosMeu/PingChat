import { useState } from 'react';
import { Check, Upload, Volume2, X } from 'lucide-react';
import { DEFAULT_EDGE_VOICE, EDGE_NEURAL_VOICES, playNeuralVoice } from '../services/tts';
import type { CharacterCard, ChatSession } from '../types';
import { resizeImageToDataUrl } from '../utils/cardParser';
import { createId } from '../utils/id';
import { Avatar, GroupAvatar } from './Avatar';

interface CreateGroupModalProps {
  characters: CharacterCard[];
  onClose: () => void;
  onCreate: (title: string, memberIds: string[], chatScenario: string) => void;
}

export function CreateGroupModal({ characters, onClose, onCreate }: CreateGroupModalProps) {
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [scenario, setScenario] = useState('');

  const toggle = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = () => {
    if (selected.length === 0) return;
    const names = characters
      .filter((c) => selected.includes(c.id))
      .map((c) => c.alias || c.name)
      .slice(0, 3)
      .join(', ');
    onCreate(title.trim() || names || 'New Group', selected, scenario.trim());
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>New Group Chat</span>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Group Name (guides the group's topic &amp; vibe for the AI)</label>
            <input
              type="text"
              placeholder="e.g. Friday Night Plans, Study Group, Secret Birthday..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Group Situation / Context (optional)</label>
            <textarea
              placeholder="What is this group chat about? e.g. Friends planning a weekend trip..."
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              style={{ minHeight: 60 }}
            />
          </div>
          <div className="field">
            <label>Select Members ({selected.length} selected)</label>
            {characters.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                Import or create some contacts first in the Contacts tab.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 240, overflowY: 'auto' }}>
                {characters.map((c) => {
                  const isOn = selected.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggle(c.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: isOn ? 'rgba(7, 193, 96, 0.14)' : 'var(--bg-elevated)',
                        textAlign: 'left',
                      }}
                    >
                      <Avatar src={c.avatar} name={c.alias || c.name} size={34} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 500 }}>{c.alias || c.name}</div>
                        {c.alias && (
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{c.name}</div>
                        )}
                      </div>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 99,
                          border: `2px solid ${isOn ? 'var(--wechat-green)' : 'var(--border-strong)'}`,
                          background: isOn ? 'var(--wechat-green)' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                        }}
                      >
                        {isOn && <Check size={12} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={selected.length === 0} onClick={handleSubmit}>
            Create Group
          </button>
        </div>
      </div>
    </div>
  );
}

interface ForwardModalProps {
  chats: ChatSession[];
  characters: CharacterCard[];
  currentChatId: string;
  onClose: () => void;
  onSelectChat: (targetChatId: string) => void;
}

export function ForwardModal({
  chats,
  characters,
  currentChatId,
  onClose,
  onSelectChat,
}: ForwardModalProps) {
  const targets = chats.filter((c) => c.id !== currentChatId);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Forward Message To...</span>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {targets.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No other chats available.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {targets.map((c) => {
                const members = c.memberIds
                  .map((id) => characters.find((ch) => ch.id === id))
                  .filter((x): x is CharacterCard => Boolean(x));
                const title =
                  c.type === 'dm' && members[0] ? members[0].alias || members[0].name : c.title;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onSelectChat(c.id);
                      onClose();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-elevated)',
                      textAlign: 'left',
                    }}
                  >
                    {c.type === 'group' ? (
                      <GroupAvatar members={members} customAvatar={c.avatar} title={title} size={36} />
                    ) : (
                      <Avatar src={members[0]?.avatar} name={title} size={36} />
                    )}
                    <span style={{ fontWeight: 500 }}>{title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface CharacterEditorModalProps {
  initial?: CharacterCard | null;
  ttsBaseUrl: string;
  onClose: () => void;
  onSave: (card: CharacterCard) => void;
  onDelete?: (id: string) => void;
  onStartChat?: (id: string) => void;
}

export function CharacterEditorModal({
  initial,
  ttsBaseUrl,
  onClose,
  onSave,
  onDelete,
  onStartChat,
}: CharacterEditorModalProps) {
  const isNew = !initial;
  const [name, setName] = useState(initial?.name ?? '');
  const [alias, setAlias] = useState(initial?.alias ?? '');
  const [avatar, setAvatar] = useState<string | undefined>(initial?.avatar);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [personality, setPersonality] = useState(initial?.personality ?? '');
  const [scenario, setScenario] = useState(initial?.scenario ?? '');
  const [textingNotes, setTextingNotes] = useState(initial?.textingNotes ?? '');
  const [statusText, setStatusText] = useState(initial?.statusText ?? '');
  const [mood, setMood] = useState(initial?.mood ?? '');
  const [relationshipScore, setRelationshipScore] = useState<number>(
    initial?.relationshipScore ?? 50,
  );
  const [relationshipLabel, setRelationshipLabel] = useState(
    initial?.relationshipLabel ?? 'Acquaintance',
  );
  const [presence, setPresence] = useState<'' | 'online' | 'busy' | 'away'>(
    initial?.presence ?? '',
  );
  const [voiceName, setVoiceName] = useState(
    initial?.voiceName && initial.voiceName.includes('-')
      ? initial.voiceName
      : DEFAULT_EDGE_VOICE,
  );
  const [voiceRate, setVoiceRate] = useState(initial?.voiceRate ?? 1.0);
  const [voicePitch, setVoicePitch] = useState(initial?.voicePitch ?? 1.0);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [firstMes, setFirstMes] = useState(initial?.first_mes ?? '');
  const [postHistory, setPostHistory] = useState(initial?.post_history_instructions ?? '');

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      setAvatar(dataUrl);
    } catch {
      // ignore
    }
  };

  const handleSave = () => {
    if (!name.trim()) return;
    const now = Date.now();
    const card: CharacterCard = {
      id: initial?.id ?? createId('char'),
      name: name.trim(),
      alias: alias.trim(),
      avatar,
      description,
      personality,
      scenario,
      first_mes: firstMes,
      mes_example: initial?.mes_example ?? '',
      system_prompt: initial?.system_prompt ?? '',
      post_history_instructions: postHistory,
      creator_notes: initial?.creator_notes ?? '',
      tags: initial?.tags ?? [],
      textingNotes,
      statusText: statusText.trim(),
      mood: mood.trim() || undefined,
      relationshipScore,
      relationshipLabel: relationshipLabel.trim() || undefined,
      presence: presence || undefined,
      voiceName: voiceName.trim() || DEFAULT_EDGE_VOICE,
      voiceRate,
      voicePitch,
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    };
    onSave(card);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isNew ? 'New Contact' : `Contact: ${initial.alias || initial.name}`}</span>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
            <Avatar src={avatar} name={name || '?'} size={62} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Change Avatar
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                />
              </label>
              {!isNew && onStartChat && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    onStartChat(initial.id);
                    onClose();
                  }}
                >
                  Open Chat
                </button>
              )}
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Character Name (used in prompts)</label>
              <input
                type="text"
                placeholder="e.g. Chloe"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <label>WeChat Remark / Alias (display only)</label>
              <input
                type="text"
                placeholder="e.g. Chloe ❤️"
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Live Status (DM header)</label>
              <input
                type="text"
                placeholder="e.g. Online, At work, Sleepy..."
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Current Mood</label>
              <input
                type="text"
                placeholder="e.g. happy, teasing, flustered..."
                value={mood}
                onChange={(e) => setMood(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Relationship Label</label>
              <input
                type="text"
                placeholder="e.g. Acquaintance, Close Friend, Rival..."
                value={relationshipLabel}
                onChange={(e) => setRelationshipLabel(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Affinity ({relationshipScore}/100)</label>
              <input
                type="range"
                min={0}
                max={100}
                value={relationshipScore}
                onChange={(e) => setRelationshipScore(parseInt(e.target.value, 10))}
                style={{ width: '100%', accentColor: 'var(--wechat-green)' }}
              />
            </div>
          </div>

          <div className="field">
            <label>Presence Dot</label>
            <select
              value={presence}
              onChange={(e) =>
                setPresence(e.target.value as '' | 'online' | 'busy' | 'away')
              }
            >
              <option value="">Auto (from status/mood)</option>
              <option value="online">Online (Green)</option>
              <option value="busy">Busy (Amber)</option>
              <option value="away">Away / Sleeping (Gray)</option>
            </select>
          </div>

          <div className="section-card" style={{ padding: '10px 12px', marginBottom: 12 }}>
            <div className="section-card-title" style={{ marginBottom: 8, fontSize: 13 }}>
              <span>Neural Voice (Edge TTS)</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={testingVoice}
                onClick={() => {
                  setVoiceError(null);
                  playNeuralVoice({
                    customTtsUrl: ttsBaseUrl,
                    text: `Hey! This is ${name || 'me'}, testing my voice message.`,
                    voice: voiceName.trim() || DEFAULT_EDGE_VOICE,
                    speed: voiceRate,
                    pitch: voicePitch,
                    onLoading: () => setTestingVoice(true),
                    onStart: () => setTestingVoice(true),
                    onEnd: () => setTestingVoice(false),
                    onError: (msg) => {
                      setTestingVoice(false);
                      setVoiceError(msg);
                    },
                  });
                }}
              >
                <Volume2 size={13} /> {testingVoice ? 'Playing...' : 'Test Voice'}
              </button>
            </div>
            <div className="field">
              <label>Voice</label>
              <select
                value={EDGE_NEURAL_VOICES.some((v) => v.id === voiceName) ? voiceName : ''}
                onChange={(e) => {
                  if (e.target.value) setVoiceName(e.target.value);
                }}
              >
                {EDGE_NEURAL_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid-2">
              <div className="field" style={{ marginBottom: 0 }}>
                <label>
                  Speed <span>{voiceRate.toFixed(2)}x</span>
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.7"
                  max="1.4"
                  value={voiceRate}
                  onChange={(e) => setVoiceRate(parseFloat(e.target.value) || 1.0)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>
                  Pitch <span>{voicePitch.toFixed(2)}</span>
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.7"
                  max="1.3"
                  value={voicePitch}
                  onChange={(e) => setVoicePitch(parseFloat(e.target.value) || 1.0)}
                />
              </div>
            </div>
            {voiceError && (
              <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 6 }}>
                {voiceError}
              </div>
            )}
          </div>

          <div className="field">
            <label>Texting Style Notes (WeChat adaptation)</label>
            <textarea
              placeholder="e.g. Types fast in lowercase, uses lots of 'lmao' and double texts when excited..."
              value={textingNotes}
              onChange={(e) => setTextingNotes(e.target.value)}
              style={{ minHeight: 58 }}
            />
          </div>

          <div className="field">
            <label>Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="field">
            <label>Personality</label>
            <textarea
              value={personality}
              onChange={(e) => setPersonality(e.target.value)}
              style={{ minHeight: 60 }}
            />
          </div>

          <div className="field">
            <label>Card Scenario</label>
            <textarea
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              style={{ minHeight: 58 }}
            />
          </div>

          <div className="field">
            <label>Original First Message (reference only — not auto-sent)</label>
            <textarea
              value={firstMes}
              onChange={(e) => setFirstMes(e.target.value)}
              style={{ minHeight: 64 }}
            />
          </div>

          <div className="field">
            <label>Post-History Instructions (optional)</label>
            <textarea
              value={postHistory}
              onChange={(e) => setPostHistory(e.target.value)}
              style={{ minHeight: 52 }}
            />
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {!isNew && onDelete && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (confirm(`Delete contact "${initial.name}"?`)) {
                    onDelete(initial.id);
                    onClose();
                  }
                }}
              >
                Delete
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={!name.trim()} onClick={handleSave}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
