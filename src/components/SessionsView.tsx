import { useState } from 'react';
import { Check, Copy, Layers, Pause, Pencil, Play, Plus, Trash2, Users, X } from './icons';
import type { CharacterCard, RpSession, UserPersona } from '../types';
import { formatTimeShort } from '../utils/id';
import { Avatar } from './Avatar';
import { Dropdown } from './Dropdown';

interface SessionsViewProps {
  sessions: RpSession[];
  activeSessionId: string;
  activeChatsCount: number;
  activeMessagesCount: number;
  allCharacters: CharacterCard[];
  personas: UserPersona[];
  onSwitchSession: (sessionId: string) => void;
  onCreateSession: (data: {
    name: string;
    description: string;
    characterIds: string[];
    activePersonaId?: string;
  }) => void;
  onUpdateSession: (
    sessionId: string,
    patch: { name: string; description: string; characterIds: string[]; activePersonaId?: string },
  ) => void;
  onDuplicateSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
}

export function SessionsView({
  sessions,
  activeSessionId,
  activeChatsCount,
  activeMessagesCount,
  allCharacters,
  personas,
  onSwitchSession,
  onCreateSession,
  onUpdateSession,
  onDuplicateSession,
  onDeleteSession,
}: SessionsViewProps) {
  const [editorMode, setEditorMode] = useState<'new' | RpSession | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [selectedCharIds, setSelectedCharIds] = useState<string[]>([]);
  const [personaDraft, setPersonaDraft] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openNew = () => {
    setEditorMode('new');
    setNameDraft('');
    setDescDraft('');
    setSelectedCharIds(allCharacters.map((c) => c.id));
    setPersonaDraft(personas[0]?.id || '');
  };

  const openEdit = (sess: RpSession) => {
    setEditorMode(sess);
    setNameDraft(sess.name);
    setDescDraft(sess.description || '');
    setSelectedCharIds([...sess.characterIds]);
    setPersonaDraft(sess.activePersonaId || personas[0]?.id || '');
  };

  const toggleChar = (id: string) => {
    setSelectedCharIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSaveEditor = () => {
    const cleanName = nameDraft.trim() || 'Untitled Session';
    const payload = {
      name: cleanName,
      description: descDraft.trim(),
      characterIds: selectedCharIds,
      activePersonaId: personaDraft || undefined,
    };
    if (editorMode === 'new') {
      onCreateSession(payload);
    } else if (editorMode) {
      onUpdateSession(editorMode.id, payload);
    }
    setEditorMode(null);
  };

  const sortedSessions = [...sessions].sort((a, b) => {
    if (a.id === activeSessionId) return -1;
    if (b.id === activeSessionId) return 1;
    return b.updatedAt - a.updatedAt;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Layers size={18} color="var(--wechat-green)" />
          <span className="panel-title">Sessions ({sessions.length})</span>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
          <Plus size={14} /> New Session
        </button>
      </div>

      <div className="scroll-list" style={{ padding: 16, maxWidth: 820, width: '100%', margin: '0 auto' }}>
        <p style={{ fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.5 }}>
          Each session keeps its own active cast, DMs, group chats, long-term memories, and live
          character moods. Inactive sessions stay completely paused (no Living World or idle
          triggers) until you press <strong>Play</strong>.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sortedSessions.map((sess) => {
            const isActive = sess.id === activeSessionId;
            const cast = allCharacters.filter((c) => sess.characterIds.includes(c.id));
            const chatCount = isActive ? activeChatsCount : sess.chats.length;
            const msgCount = isActive
              ? activeMessagesCount
              : sess.chats.reduce((acc, c) => acc + c.messages.length, 0);
            const personaName = personas.find((p) => p.id === sess.activePersonaId)?.name;

            return (
              <div
                key={sess.id}
                className={`section-card session-card ${isActive ? 'active' : ''}`}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 'calc(15.5px * var(--font-scale, 1))', fontWeight: 600 }}>{sess.name}</span>
                      {isActive ? (
                        <span className="pill-tag green">
                          <Play size={10} fill="currentColor" /> Active
                        </span>
                      ) : (
                        <span className="pill-tag">
                          <Pause size={10} /> Paused
                        </span>
                      )}
                    </div>

                    {sess.description && (
                      <div
                        style={{
                          fontSize: 'calc(12.5px * var(--font-scale, 1))',
                          color: 'var(--text-secondary)',
                          marginTop: 4,
                        }}
                      >
                        {sess.description}
                      </div>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginTop: 8,
                        fontSize: 'calc(11.5px * var(--font-scale, 1))',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>
                        <Users size={12} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                        {cast.length} {cast.length === 1 ? 'character' : 'characters'}
                      </span>
                      <span>•</span>
                      <span>
                        {chatCount} {chatCount === 1 ? 'chat' : 'chats'}
                      </span>
                      <span>•</span>
                      <span>{msgCount} msgs</span>
                      {personaName && (
                        <>
                          <span>•</span>
                          <span>Persona: {personaName}</span>
                        </>
                      )}
                      <span>•</span>
                      <span>Updated {formatTimeShort(sess.updatedAt)}</span>
                    </div>

                    {cast.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                          marginTop: 10,
                        }}
                      >
                        {cast.slice(0, 8).map((ch) => (
                          <div
                            key={ch.id}
                            title={ch.alias || ch.name}
                            className="cast-chip"
                          >
                            <Avatar src={ch.avatar} name={ch.alias || ch.name} size={18} />
                            <span>{ch.alias || ch.name}</span>
                          </div>
                        ))}
                        {cast.length > 8 && (
                          <span style={{ fontSize: 'calc(11.5px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                            +{cast.length - 8} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    {!isActive && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onSwitchSession(sess.id)}
                        title="Activate this session and pause the current one"
                      >
                        <Play size={13} fill="currentColor" /> Play
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEdit(sess)}
                      title="Edit cast & name"
                    >
                      <Pencil size={13} /> {isActive ? 'Edit Cast' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onDuplicateSession(sess.id)}
                      title="Duplicate session"
                    >
                      <Copy size={14} />
                    </button>
                    {sessions.length > 1 && (
                      confirmDeleteId === sess.id ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            onDeleteSession(sess.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn danger"
                          onClick={() => setConfirmDeleteId(sess.id)}
                          title="Delete session"
                        >
                          <Trash2 size={14} />
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* CREATE / EDIT SESSION MODAL */}
      {editorMode && (
        <div className="modal-backdrop" onClick={() => setEditorMode(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <span>{editorMode === 'new' ? 'New Session' : `Edit "${editorMode.name}"`}</span>
              <button className="icon-btn" onClick={() => setEditorMode(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Session Name</label>
                <input
                  type="text"
                  placeholder="e.g. Anime Crossover, Quiet Slice-of-Life, Stress Test..."
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="field">
                <label>Notes / Theme (optional)</label>
                <input
                  type="text"
                  placeholder="Short note to remember what this session is about..."
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                />
              </div>

              {personas.length > 1 && (
                <div className="field">
                  <label>Default Persona for this Session</label>
                  <Dropdown
                    value={personaDraft}
                    options={personas.map((p) => ({ value: p.id, label: p.name }))}
                    onChange={setPersonaDraft}
                    ariaLabel="Default persona"
                  />
                </div>
              )}

              <div className="field" style={{ marginBottom: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <label style={{ margin: 0 }}>
                    Active Characters ({selectedCharIds.length}/{allCharacters.length})
                  </label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setSelectedCharIds(allCharacters.map((c) => c.id))}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setSelectedCharIds([])}
                    >
                      None
                    </button>
                  </div>
                </div>

                {allCharacters.length === 0 ? (
                  <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                    No contacts imported yet. You can import cards anytime in Contacts.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                    {allCharacters.map((ch) => {
                      const on = selectedCharIds.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`member-chip ${on ? 'active' : ''}`}
                          onClick={() => toggleChar(ch.id)}
                        >
                          <Avatar src={ch.avatar} name={ch.alias || ch.name} size={22} />
                          <span>{ch.alias || ch.name}</span>
                          {on && <Check size={13} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setEditorMode(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSaveEditor}>
                {editorMode === 'new' ? 'Create & Play' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
