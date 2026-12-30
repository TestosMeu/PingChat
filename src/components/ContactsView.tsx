import { useState } from 'react';
import { MessageCircle, Pencil, Search, Upload, UserPlus, Users } from 'lucide-react';
import type { CharacterCard } from '../types';
import { computeCharacterPresence, getMoodMeta } from '../utils/id';
import { Avatar } from './Avatar';

interface ContactsViewProps {
  characters: CharacterCard[];
  onImportCards: (files: FileList) => void;
  onOpenNewContact: () => void;
  onEditContact: (card: CharacterCard) => void;
  onStartDm: (characterId: string) => void;
  onOpenCreateGroup: () => void;
}

export function ContactsView({
  characters,
  onImportCards,
  onOpenNewContact,
  onEditContact,
  onStartDm,
  onOpenCreateGroup,
}: ContactsViewProps) {
  const [query, setQuery] = useState('');

  const filtered = [...characters]
    .filter((c) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.alias || '').toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => (a.alias || a.name).localeCompare(b.alias || b.name));

  return (
    <>
      <div className="panel-header">
        <span className="panel-title">Contacts ({characters.length})</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <label className="icon-btn" title="Import Card (.png / .json)" style={{ cursor: 'pointer' }}>
            <Upload size={18} />
            <input
              type="file"
              accept=".png,.json,image/png,application/json"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportCards(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </label>
          <button className="icon-btn" title="New Contact" onClick={onOpenNewContact}>
            <UserPlus size={18} />
          </button>
        </div>
      </div>

      <div className="search-wrap">
        <div className="search-box">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search contacts..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="scroll-list">
        {/* Quick actions row WeChat style */}
        <div className="chat-row" onClick={onOpenCreateGroup}>
          <div
            className="avatar-box"
            style={{ width: 40, height: 40, background: 'var(--wechat-green)' }}
          >
            <Users size={20} />
          </div>
          <div className="chat-row-body">
            <div className="chat-row-name">Group Chats</div>
            <div className="chat-row-preview">Start a new group conversation</div>
          </div>
        </div>

        <label className="chat-row" style={{ cursor: 'pointer' }}>
          <div
            className="avatar-box"
            style={{ width: 40, height: 40, background: 'var(--info)' }}
          >
            <Upload size={18} />
          </div>
          <div className="chat-row-body">
            <div className="chat-row-name">Add Contact from File</div>
            <div className="chat-row-preview">Import contact profile</div>
          </div>
          <input
            type="file"
            accept=".png,.json,image/png,application/json"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportCards(e.target.files);
              }
              e.target.value = '';
            }}
          />
        </label>

        {filtered.length === 0 ? (
          <div className="empty-state" style={{ padding: '32px 20px' }}>
            <p style={{ fontSize: 13 }}>No contacts found.</p>
          </div>
        ) : (
          filtered.map((card) => {
            const moodMeta = getMoodMeta(card.mood);
            return (
              <div key={card.id} className="chat-row" onClick={() => onStartDm(card.id)}>
                <Avatar
                  src={card.avatar}
                  name={card.alias || card.name}
                  size={42}
                  presence={computeCharacterPresence(card)}
                />
                <div className="chat-row-body">
                  <div className="chat-row-name" style={{ gap: 6 }}>
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      {card.alias || card.name}
                    </span>
                    {moodMeta && (
                      <span
                        className="mood-badge"
                        style={{ flexShrink: 0 }}
                        title={`${moodMeta.emoji} ${moodMeta.label}`}
                      >
                        {moodMeta.emoji} {moodMeta.label}
                      </span>
                    )}
                  </div>
                  <div className="chat-row-preview">
                    {card.statusText ||
                      card.textingNotes ||
                      card.personality ||
                      card.description ||
                      'Tap to message'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                  <button
                    className="icon-btn"
                    title="Edit Contact"
                    onClick={() => onEditContact(card)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Message"
                    onClick={() => onStartDm(card.id)}
                  >
                    <MessageCircle size={16} color="var(--wechat-green)" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
