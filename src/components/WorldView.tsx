import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type { CharacterCard, ChatMessage, ChatSession, UserPersona } from '../types';
import { formatTimeShort, getMoodMeta } from '../utils/id';
import { Avatar } from './Avatar';

interface WorldViewProps {
  scenes: ChatSession[];
  activeSceneId: string | null;
  allCharacters: CharacterCard[];
  activePersona: UserPersona | undefined;
  typingCharacter: CharacterCard | null;
  streamingState: { character: CharacterCard; bubbles: string[] } | null;
  isGenerating: boolean;
  onSelectScene: (sceneId: string | null) => void;
  onCreateScene: (title: string, description: string) => void;
  onDeleteScene: (sceneId: string) => void;
  onUpdateScene: (sceneId: string, patch: Partial<ChatSession>) => void;
  onTogglePresent: (sceneId: string, characterId: string, enter: boolean) => void;
  onSendAction: (sceneId: string, text: string) => void;
  onTriggerSceneReply: (sceneId: string, mode?: 'normal' | 'continue', targetMsgId?: string) => void;
  onRegenerateMessage: (sceneId: string, msgId: string) => void;
  onEditMessage: (sceneId: string, msgId: string, newContent: string) => void;
  onDeleteMessage: (sceneId: string, msgId: string) => void;
  onClearScene: (sceneId: string) => void;
  onStopGeneration: (sceneId: string) => void;
}

/** Renders RP scene prose: **bold**, *italic action narration*, and crisp spoken dialogue */
function renderSceneProse(text: string) {
  const paragraphs = text.split(/\n+/);
  return paragraphs.map((para, pIdx) => {
    const tokens = para.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
    return (
      <p key={pIdx} className="scene-para">
        {tokens.map((tok, tIdx) => {
          if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
            return <strong key={tIdx}>{tok.slice(2, -2)}</strong>;
          }
          if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
              <em key={tIdx} className="scene-action-italic">
                {tok.slice(1, -1)}
              </em>
            );
          }
          return <span key={tIdx}>{tok}</span>;
        })}
      </p>
    );
  });
}

export function WorldView({
  scenes,
  activeSceneId,
  allCharacters,
  activePersona,
  typingCharacter,
  streamingState,
  isGenerating,
  onSelectScene,
  onCreateScene,
  onDeleteScene,
  onUpdateScene,
  onTogglePresent,
  onSendAction,
  onTriggerSceneReply,
  onRegenerateMessage,
  onEditMessage,
  onDeleteMessage,
  onClearScene,
  onStopGeneration,
}: WorldViewProps) {
  const [draft, setDraft] = useState('');
  const [newLocOpen, setNewLocOpen] = useState(false);
  const [newLocTitle, setNewLocTitle] = useState('');
  const [newLocDesc, setNewLocDesc] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editRoomOpen, setEditRoomOpen] = useState(false);
  const [roomTitleDraft, setRoomTitleDraft] = useState('');
  const [roomDescDraft, setRoomDescDraft] = useState('');
  const [roomAuthorNoteDraft, setRoomAuthorNoteDraft] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 768,
  );
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const activeScene = scenes.find((s) => s.id === activeSceneId) || scenes[0] || null;
  const presentChars = activeScene
    ? activeScene.memberIds
        .map((id) => allCharacters.find((c) => c.id === id))
        .filter((x): x is CharacterCard => Boolean(x))
    : [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeScene?.id, activeScene?.messages.length, streamingState?.bubbles[0], typingCharacter?.id]);

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean || !activeScene) return;
    onSendAction(activeScene.id, clean);
    setDraft('');
  };

  const handleCreateLocation = () => {
    const title = newLocTitle.trim();
    if (!title) return;
    onCreateScene(
      title,
      newLocDesc.trim() || `In-person location: ${title}.`,
    );
    setNewLocTitle('');
    setNewLocDesc('');
    setNewLocOpen(false);
  };

  const showSidebar = !isMobile || !activeSceneId;
  const showScenePane = !isMobile || Boolean(activeSceneId);

  return (
    <div className="world-layout">
      {/* LEFT SIDEBAR: LOCATIONS LIST */}
      {showSidebar && (
      <aside className="world-sidebar">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Building2 size={18} color="var(--wechat-green)" />
            <span className="panel-title">Real World</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            title="New Location"
            onClick={() => setNewLocOpen(true)}
          >
            <Plus size={19} />
          </button>
        </div>

        <div className="scroll-list">
          {scenes.map((sc) => {
            const inside = sc.memberIds
              .map((id) => allCharacters.find((c) => c.id === id))
              .filter((x): x is CharacterCard => Boolean(x));
            const isSelected = activeScene?.id === sc.id;
            const lastMsg = sc.messages[sc.messages.length - 1];

            return (
              <div
                key={sc.id}
                className={`chat-row ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectScene(sc.id)}
              >
                <div
                  className="avatar-box"
                  style={{
                    width: 42,
                    height: 42,
                    background: isSelected ? 'var(--wechat-green)' : 'var(--bg-elevated)',
                    color: isSelected ? '#fff' : 'var(--text-primary)',
                    position: 'relative',
                  }}
                >
                  <MapPin size={19} />
                  {sc.unreadCount > 0 && <span className="unread-badge">{sc.unreadCount}</span>}
                </div>
                <div className="chat-row-body">
                  <div className="chat-row-top">
                    <div className="chat-row-name">{sc.title}</div>
                    <span className="pill-tag">{inside.length} here</span>
                  </div>
                  <div className="chat-row-preview">
                    {inside.length > 0
                      ? inside.map((c) => c.alias || c.name).join(', ')
                      : lastMsg
                        ? lastMsg.content
                        : 'Empty room — invite someone in'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
      )}

      {/* RIGHT PANE: LIVE IN-PERSON SCENE */}
      {showScenePane && (
      <section className="world-scene-pane">
        {!activeScene ? (
          <div className="empty-state">
            <MapPin size={48} opacity={0.22} />
            <p>Select or create a location to interact in person.</p>
          </div>
        ) : (
          <>
            {/* SCENE HEADER */}
            <div className="panel-header" style={{ height: 'auto', minHeight: 56, padding: '8px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                <button
                  type="button"
                  className="icon-btn world-mobile-back"
                  onClick={() => onSelectScene(null)}
                  title="Locations"
                >
                  <ArrowLeft size={19} />
                </button>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={15} color="var(--wechat-green)" />
                    <span className="panel-title">{activeScene.title}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      title="Edit room name & setting"
                      onClick={() => {
                        setRoomTitleDraft(activeScene.title);
                        setRoomDescDraft(activeScene.chatScenario || '');
                        setRoomAuthorNoteDraft(activeScene.authorNote || '');
                        setEditRoomOpen(true);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  </div>
                  {activeScene.chatScenario && (
                    <div className="panel-subtitle" title={activeScene.chatScenario}>
                      {activeScene.chatScenario}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setInviteOpen((o) => !o)}
                  title="Bring characters into or out of this room"
                >
                  <UserPlus size={14} /> Present ({presentChars.length})
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Clear scene log & memory"
                  onClick={() => onClearScene(activeScene.id)}
                >
                  <RotateCcw size={15} />
                </button>
                {scenes.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="Delete location"
                    onClick={() => onDeleteScene(activeScene.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>

            {/* PRESENT CHARACTERS STRIP */}
            <div className="scene-present-bar">
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)', flexShrink: 0 }}>
                In room:
              </span>
              {presentChars.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Nobody here yet — click <strong>Present</strong> to call someone in, or invite
                  them over via chat!
                </span>
              ) : (
                presentChars.map((ch) => {
                  const mood = getMoodMeta(ch.mood);
                  return (
                    <div key={ch.id} className="scene-char-chip">
                      <Avatar src={ch.avatar} name={ch.alias || ch.name} size={20} />
                      <span>{ch.alias || ch.name}</span>
                      {mood && <span title={mood.label}>{mood.emoji}</span>}
                      <button
                        type="button"
                        className="scene-chip-remove"
                        title={`Have ${ch.alias || ch.name} leave ${activeScene.title}`}
                        onClick={() => onTogglePresent(activeScene.id, ch.id, false)}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* INVITE / CALL-IN POPOVER */}
            {inviteOpen && (
              <div className="scene-invite-drawer">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    Who is in {activeScene.title}?
                  </span>
                  <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setInviteOpen(false)}>
                    <X size={14} />
                  </button>
                </div>
                {allCharacters.length === 0 ? (
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    No active characters in this session.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    {allCharacters.map((ch) => {
                      const isHere = activeScene.memberIds.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => onTogglePresent(activeScene.id, ch.id, !isHere)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '5px 10px 5px 6px',
                            borderRadius: 999,
                            border: `1px solid ${isHere ? 'var(--wechat-green)' : 'var(--border-subtle)'}`,
                            background: isHere ? 'rgba(7, 193, 96, 0.14)' : 'var(--bg-input)',
                            color: 'var(--text-primary)',
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          <Avatar src={ch.avatar} name={ch.alias || ch.name} size={20} />
                          <span>{ch.alias || ch.name}</span>
                          {isHere ? (
                            <UserMinus size={12} color="var(--wechat-green)" />
                          ) : (
                            <Plus size={12} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* SCENE NARRATIVE FEED */}
            <div className="scene-feed">
              <div className="scene-feed-inner">
                {activeScene.messages.length === 0 && !streamingState && !typingCharacter && (
                  <div className="scene-empty-card">
                    <MapPin size={22} color="var(--wechat-green)" />
                    <div style={{ fontWeight: 600, fontSize: 14.5 }}>{activeScene.title}</div>
                    <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: 0 }}>
                      {activeScene.chatScenario ||
                        'Face-to-face roleplay space. No texting rules — characters interact with you and each other in person using dialogue and *actions*.'}
                    </p>
                  </div>
                )}

                {activeScene.messages.map((msg: ChatMessage) => {
                  if (msg.senderId === 'system') {
                    return (
                      <div key={msg.id} className="scene-event-pill">
                        {msg.content}
                      </div>
                    );
                  }

                  const isUser = msg.senderId === 'user';
                  const senderChar = isUser
                    ? undefined
                    : allCharacters.find((c) => c.id === msg.senderId);

                  return (
                    <article
                      key={msg.id}
                      className={`scene-entry ${isUser ? 'is-user' : 'is-char'}`}
                    >
                      <div className="scene-entry-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          {isUser ? (
                            <Avatar
                              src={activePersona?.avatar}
                              name={activePersona?.name || 'You'}
                              size={32}
                            />
                          ) : (
                            <Avatar
                              src={senderChar?.avatar}
                              name={senderChar?.alias || msg.senderName}
                              size={32}
                            />
                          )}
                          <div>
                            <div className="scene-entry-name">
                              {isUser
                                ? activePersona?.name || 'You'
                                : senderChar?.alias || msg.senderName}
                            </div>
                            <div className="scene-entry-time">
                              {formatTimeShort(msg.timestamp)}
                              {msg.edited ? ' · edited' : ''}
                            </div>
                          </div>
                        </div>

                        <div className="scene-entry-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 26, height: 26 }}
                            title="Edit"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditingMsgText(msg.content);
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                          {!isUser && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 26, height: 26 }}
                              title="Regenerate"
                              onClick={() => onRegenerateMessage(activeScene.id, msg.id)}
                            >
                              <RefreshCw size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn danger"
                            style={{ width: 26, height: 26 }}
                            title="Delete"
                            onClick={() => onDeleteMessage(activeScene.id, msg.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {editingMsgId === msg.id ? (
                        <div style={{ marginTop: 8 }}>
                          <textarea
                            value={editingMsgText}
                            onChange={(e) => setEditingMsgText(e.target.value)}
                            style={{
                              width: '100%',
                              minHeight: 84,
                              background: 'var(--bg-input)',
                              border: '1px solid var(--wechat-green)',
                              borderRadius: 8,
                              padding: 8,
                              fontSize: 13.5,
                              color: 'var(--text-primary)',
                            }}
                            autoFocus
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setEditingMsgId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                if (editingMsgText.trim()) {
                                  onEditMessage(activeScene.id, msg.id, editingMsgText.trim());
                                }
                                setEditingMsgId(null);
                              }}
                            >
                              <Check size={13} /> Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="scene-entry-body">{renderSceneProse(msg.content)}</div>
                      )}
                    </article>
                  );
                })}

                {streamingState && streamingState.bubbles.length > 0 && (
                  <article className="scene-entry is-char">
                    <div className="scene-entry-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <Avatar
                          src={streamingState.character.avatar}
                          name={streamingState.character.alias || streamingState.character.name}
                          size={32}
                        />
                        <div className="scene-entry-name">
                          {streamingState.character.alias || streamingState.character.name}
                        </div>
                      </div>
                    </div>
                    <div className="scene-entry-body">
                      {renderSceneProse(streamingState.bubbles.join('\n\n'))}
                    </div>
                  </article>
                )}

                {typingCharacter && !streamingState && (
                  <div className="scene-event-pill">
                    {typingCharacter.alias || typingCharacter.name} is reacting...
                  </div>
                )}

                <div ref={endRef} />
              </div>
            </div>

            {/* SCENE COMPOSER */}
            <div className="composer-wrap">
              <div className="composer-row">
                {isGenerating ? (
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="Stop generation"
                    onClick={() => onStopGeneration(activeScene.id)}
                  >
                    <Square size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={presentChars.length === 0}
                    title="Prompt characters in the room to act/continue"
                    onClick={() => onTriggerSceneReply(activeScene.id, 'normal')}
                  >
                    <Sparkles size={17} color={presentChars.length > 0 ? 'var(--wechat-green)' : undefined} />
                  </button>
                )}

                <textarea
                  className="composer-input"
                  rows={1}
                  placeholder={
                    presentChars.length > 0
                      ? `Describe what you say or do in ${activeScene.title}... (use *asterisks* for actions)`
                      : `Invite someone into ${activeScene.title} or describe the scene...`
                  }
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    e.target.style.height = '38px';
                    e.target.style.height = `${Math.min(130, e.target.scrollHeight)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                />
                <button
                  type="button"
                  className="send-btn"
                  disabled={!draft.trim()}
                  onClick={handleSend}
                  title="Act / Speak"
                >
                  <Send size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      )}

      {/* NEW LOCATION MODAL */}
      {newLocOpen && (
        <div className="modal-backdrop" onClick={() => setNewLocOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <span>New Real World Location</span>
              <button className="icon-btn" onClick={() => setNewLocOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Location Name</label>
                <input
                  type="text"
                  placeholder="e.g. Cafeteria, Rooftop, Lounge, Training Track..."
                  value={newLocTitle}
                  onChange={(e) => setNewLocTitle(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Atmosphere / Setting Description</label>
                <textarea
                  style={{ minHeight: 80 }}
                  placeholder="Describe what the room looks and feels like so characters interact with the environment..."
                  value={newLocDesc}
                  onChange={(e) => setNewLocDesc(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setNewLocOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!newLocTitle.trim()}
                onClick={handleCreateLocation}
              >
                Create Location
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT ROOM MODAL */}
      {editRoomOpen && activeScene && (
        <div className="modal-backdrop" onClick={() => setEditRoomOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <span>Edit Location</span>
              <button className="icon-btn" onClick={() => setEditRoomOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Location Name</label>
                <input
                  type="text"
                  value={roomTitleDraft}
                  onChange={(e) => setRoomTitleDraft(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Atmosphere / Setting Description</label>
                <textarea
                  style={{ minHeight: 80 }}
                  value={roomDescDraft}
                  onChange={(e) => setRoomDescDraft(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Author&apos;s Note (Tone / Direction for this Room)</label>
                <textarea
                  style={{ minHeight: 64 }}
                  placeholder="Optional steering injected near the end of scene history..."
                  value={roomAuthorNoteDraft}
                  onChange={(e) => setRoomAuthorNoteDraft(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setEditRoomOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onUpdateScene(activeScene.id, {
                    title: roomTitleDraft.trim() || activeScene.title,
                    chatScenario: roomDescDraft.trim(),
                    authorNote: roomAuthorNoteDraft.trim() || undefined,
                  });
                  setEditRoomOpen(false);
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
