import { useState } from 'react';
import { Bell, BellOff, Eye, Flame, Pin, Plus, Search, Upload, UserPlus, Users, Zap } from './icons';
import type { CharacterCard, ChatSession } from '../types';
import { computeCharacterPresence, formatChatListTime, getMoodMeta } from '../utils/id';
import { Avatar, GroupAvatar } from './Avatar';
import { getLocalModeAddon } from '../utils/localAddon';

interface ChatListProps {
  chats: ChatSession[];
  characters: CharacterCard[];
  activeChatId: string | null;
  activeUserName: string;
  typingByChat: Record<string, string | null>;
  koboldOnline: boolean;
  doNotDisturb: boolean;
  livelyMode: boolean;
  customModeEnabled?: boolean;
  onToggleDnd: () => void;
  onToggleLively: () => void;
  onToggleCustomMode?: () => void;
  onSelectChat: (chatId: string) => void;
  onOpenCreateGroup: () => void;
  onImportCards: (files: FileList) => void;
  onOpenNewContact: () => void;
}

export function ChatList({
  chats,
  characters,
  activeChatId,
  activeUserName,
  typingByChat,
  doNotDisturb,
  livelyMode,
  customModeEnabled,
  onToggleDnd,
  onToggleLively,
  onToggleCustomMode,
  onSelectChat,
  onOpenCreateGroup,
  onImportCards,
  onOpenNewContact,
}: ChatListProps) {
  const localAddon = getLocalModeAddon();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const getChatMeta = (chat: ChatSession) => {
    const members = chat.memberIds
      .map((id) => characters.find((c) => c.id === id))
      .filter((x): x is CharacterCard => Boolean(x));
    const title =
      chat.type === 'dm' && members[0]
        ? members[0].alias || members[0].name
        : chat.type === 'char_dm' && members.length >= 2
          ? `${members[0].alias || members[0].name} ↔ ${members[1].alias || members[1].name}`
          : chat.title || 'Group Chat';
    return { members, title };
  };

  const filtered = chats
    .filter((chat) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      const { title } = getChatMeta(chat);
      const lastMsg = chat.messages[chat.messages.length - 1]?.content.toLowerCase() ?? '';
      return title.toLowerCase().includes(q) || lastMsg.includes(q);
    })
    .sort((a, b) => {
      if (Boolean(a.pinnedChat) !== Boolean(b.pinnedChat)) {
        return a.pinnedChat ? -1 : 1;
      }
      return b.lastActivityAt - a.lastActivityAt;
    });

  return (
    <>
      <div className="panel-header" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span className="panel-title">Chats</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, position: 'relative' }}>
          {localAddon && onToggleCustomMode && (
            <button
              className="icon-btn"
              title={customModeEnabled ? localAddon.titleOn : localAddon.titleOff}
              onClick={onToggleCustomMode}
            >
              <Flame
                size={16}
                color={customModeEnabled ? localAddon.accentColor : undefined}
                fill={customModeEnabled ? localAddon.accentColor : 'none'}
                style={{ opacity: customModeEnabled ? 1 : 0.6 }}
              />
            </button>
          )}
          <button
            className="icon-btn"
            title={
              livelyMode
                ? 'Lively Mode is ON — chats are extra active (click to return to normal)'
                : 'Lively Mode (temporarily boost autonomous activity & group banter)'
            }
            onClick={onToggleLively}
          >
            <Zap
              size={16}
              color={livelyMode ? 'var(--wechat-green)' : undefined}
              fill={livelyMode ? 'var(--wechat-green)' : 'none'}
              style={{ opacity: livelyMode ? 1 : 0.6 }}
            />
          </button>
          <button
            className="icon-btn"
            title={doNotDisturb ? 'Do Not Disturb is ON (click to resume)' : 'Do Not Disturb'}
            onClick={onToggleDnd}
          >
            {doNotDisturb ? (
              <BellOff size={17} color="var(--warning)" />
            ) : (
              <Bell size={17} style={{ opacity: 0.65 }} />
            )}
          </button>
          <button
            className="icon-btn"
            title="New..."
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Plus size={20} />
          </button>
          {menuOpen && (
            <>
              <div className="msg-menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div
                className="msg-context-menu"
                style={{ position: 'absolute', top: 40, right: 0, minWidth: 180 }}
              >
                <button
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenCreateGroup();
                  }}
                >
                  <Users size={15} /> New Group Chat
                </button>
                <button
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenNewContact();
                  }}
                >
                  <UserPlus size={15} /> Add Contact
                </button>
                <label className="menu-item" style={{ cursor: 'pointer' }}>
                  <Upload size={15} /> Import Contact
                  <input
                    type="file"
                    accept=".png,.json,image/png,application/json"
                    multiple
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        onImportCards(e.target.files);
                      }
                      setMenuOpen(false);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="search-wrap">
        <div className="search-box">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search chats..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="scroll-list">
        {filtered.length === 0 ? (
          <div className="empty-state" style={{ padding: '42px 20px' }}>
            <p style={{ fontSize: 'calc(13.5px * var(--font-scale, 1))' }}>No messages yet</p>
            <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))' }}>Add a contact or create a group to start chatting.</p>
          </div>
        ) : (
          filtered.map((chat) => {
            const { members, title } = getChatMeta(chat);
            const lastMsg = chat.messages[chat.messages.length - 1];
            const typingName = typingByChat[chat.id];
            const unreadSlice =
              chat.unreadCount > 0 ? chat.messages.slice(-chat.unreadCount) : [];
            const userMentioned =
              chat.type === 'group' &&
              unreadSlice.some((m) => {
                if (m.senderId === 'user') return false;
                const txt = m.content.toLowerCase();
                return (
                  /(?:^|\s)@all\b/i.test(m.content) ||
                  (activeUserName && txt.includes(`@${activeUserName.toLowerCase()}`))
                );
              });

            const preview = typingName
              ? chat.type === 'group' || chat.type === 'char_dm'
                ? `${typingName} is typing...`
                : 'typing...'
              : lastMsg
                ? (chat.type === 'group' || chat.type === 'char_dm') && lastMsg.senderId !== 'user'
                  ? `${lastMsg.senderName}: ${lastMsg.content}`
                  : lastMsg.content
                : chat.type === 'char_dm'
                  ? 'Private chat (Observing)'
                  : 'Start chatting...';

            return (
              <div
                key={chat.id}
                className={`chat-row ${activeChatId === chat.id ? 'active' : ''} ${
                  chat.pinnedChat ? 'pinned' : ''
                }`}
                onClick={() => onSelectChat(chat.id)}
              >
                {chat.type === 'group' || chat.type === 'char_dm' ? (
                  <GroupAvatar
                    members={members}
                    customAvatar={chat.avatar}
                    title={title}
                    size={44}
                    badge={chat.unreadCount}
                  />
                ) : (
                  <Avatar
                    src={members[0]?.avatar}
                    name={title}
                    size={44}
                    badge={chat.unreadCount}
                    presence={computeCharacterPresence(members[0])}
                  />
                )}
                <div className="chat-row-body">
                  <div className="chat-row-top">
                    <div className="chat-row-name">
                      {chat.pinnedChat && <Pin size={12} color="var(--wechat-green)" />}
                      {chat.type === 'char_dm' && (
                        <Eye
                          size={13}
                          color="var(--text-muted)"
                          style={{ flexShrink: 0 }}
                        />
                      )}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>
                      {chat.type === 'dm' && getMoodMeta(members[0]?.mood) && (
                        <span
                          title={`Mood: ${getMoodMeta(members[0]?.mood)!.label}`}
                          style={{ fontSize: 'calc(12px * var(--font-scale, 1))' }}
                        >
                          {getMoodMeta(members[0]?.mood)!.emoji}
                        </span>
                      )}
                      {chat.type === 'group' && (
                        <span className="pill-tag">{members.length + 1}</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      {chat.muted && <BellOff size={12} color="var(--text-muted)" />}
                      <span className="chat-row-time">{formatChatListTime(chat.lastActivityAt)}</span>
                    </div>
                  </div>
                  <div className={`chat-row-preview ${typingName ? 'typing' : ''}`}>
                    {userMentioned && !typingName && (
                      <span style={{ color: 'var(--danger)', fontWeight: 600, marginRight: 5 }}>
                        [You were mentioned]
                      </span>
                    )}
                    {preview}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
