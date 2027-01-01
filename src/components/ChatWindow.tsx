import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  Forward,
  ImageIcon,
  Mic,
  MoreHorizontal,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smile,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Volume2,
  X,
} from './icons';
import type { CharacterCard, ChatMessage, ChatSession, StickerItem, UserPersona } from '../types';
import { resizeImageToDataUrl } from '../utils/cardParser';
import { createId, formatDividerTime, formatTimeShort, getMoodMeta } from '../utils/id';
import { playNeuralVoice, stopVoiceAudio } from '../services/tts';
import { Avatar, GroupAvatar } from './Avatar';
import { askConfirm } from './ConfirmDialog';
import { Dropdown } from './Dropdown';
import { getUiScale } from '../utils/appearance';

const QUICK_EMOJIS = ['😂', '❤️', '👍', '😮', '😢', '🔥'];

function renderTextWithMentions(
  text: string,
  allCharacters: CharacterCard[],
  onStartDm: (characterId: string) => void,
) {
  // Parse **bold**, *bold* (WhatsApp style), and clickable @mentions (including CJK / accented names)
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|@[\w\u00C0-\u024F\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]+)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <strong key={idx}>{part.slice(1, -1)}</strong>;
    }
    if (part.startsWith('@') && part.length > 1) {
      const targetName = part.slice(1).toLowerCase();
      const matchedChar = allCharacters.find(
        (c) =>
          c.name.toLowerCase() === targetName ||
          c.name.toLowerCase().split(/\s+/)[0] === targetName ||
          (c.alias && c.alias.toLowerCase().replace(/[^\w\u00C0-\u024F]+/g, '') === targetName),
      );
      if (matchedChar) {
        return (
          <button
            key={idx}
            type="button"
            className="mention-link"
            title={`Open DM with ${matchedChar.alias || matchedChar.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onStartDm(matchedChar.id);
            }}
          >
            {part}
          </button>
        );
      }
      return (
        <span key={idx} style={{ fontWeight: 600 }}>
          {part}
        </span>
      );
    }
    return part;
  });
}

export const WALLPAPER_PRESETS: { id: string; label: string; value: string }[] = [
  { id: 'none', label: 'Default', value: '' },
  {
    id: 'midnight',
    label: 'Midnight',
    value: 'linear-gradient(160deg, #0d1321 0%, #151e31 50%, #0f172a 100%)',
  },
  {
    id: 'forest',
    label: 'Forest',
    value: 'linear-gradient(160deg, #0b1914 0%, #122820 55%, #0a1410 100%)',
  },
  {
    id: 'dusk',
    label: 'Dusk',
    value: 'linear-gradient(160deg, #1b1325 0%, #261a32 55%, #161120 100%)',
  },
  {
    id: 'paper',
    label: 'Warm Paper',
    value: 'linear-gradient(160deg, #efeae2 0%, #e6dfd5 100%)',
  },
];

interface ChatWindowProps {
  chat: ChatSession;
  globalWallpaper?: string;
  allCharacters: CharacterCard[];
  stickers: StickerItem[];
  onAddSticker: (item: StickerItem) => void;
  personas: UserPersona[];
  defaultPersonaId: string;
  typingCharacter: CharacterCard | null;
  streamingState: { character: CharacterCard; bubbles: string[] } | null;
  showFullReply?: boolean;
  isGenerating: boolean;
  isSummarizing: boolean;
  ttsBaseUrl: string;
  onNotify: (msg: string) => void;
  onBackMobile: () => void;
  onSendMessage: (
    text: string,
    replyToId?: string,
    media?: { kind: 'voice' | 'photo' | 'sticker'; durationSec?: number; photoDataUrl?: string },
  ) => void;
  onUserTypingChange: (isTyping: boolean) => void;
  onTriggerReply: (mode?: 'normal' | 'first_mes_adapter' | 'continue', targetMessageId?: string) => void;
  onRegenerateMessage: (messageId: string) => void;
  onStopGeneration: () => void;
  onSummarizeMemory: () => void;
  onEditMessage: (messageId: string, newContent: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onTogglePinMessage: (messageId: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenForward: (message: ChatMessage) => void;
  onUpdateChat: (patch: Partial<ChatSession>) => void;
  onClearChat: () => void;
  onDeleteChat: () => void;
  onToggleGroupMember: (characterId: string, add: boolean) => void;
  onOpenCharacterEditor: (char: CharacterCard) => void;
  onStartDm: (characterId: string) => void;
  pendingPrivateReply?: { chatTitle: string; senderName: string; content: string } | null;
  onClearPrivateReply: () => void;
  onReplyPrivately: (message: ChatMessage) => void;
}

export function ChatWindow({
  chat,
  globalWallpaper,
  allCharacters,
  stickers,
  onAddSticker,
  personas,
  defaultPersonaId,
  typingCharacter,
  streamingState,
  showFullReply = false,
  isGenerating,
  isSummarizing,
  ttsBaseUrl,
  onNotify,
  onBackMobile,
  onSendMessage,
  onUserTypingChange,
  onTriggerReply,
  onRegenerateMessage,
  onStopGeneration,
  onSummarizeMemory,
  onEditMessage,
  onDeleteMessage,
  onTogglePinMessage,
  onToggleReaction,
  onOpenForward,
  onUpdateChat,
  onClearChat,
  onDeleteChat,
  onToggleGroupMember,
  onOpenCharacterEditor,
  onStartDm,
  pendingPrivateReply,
  onClearPrivateReply,
  onReplyPrivately,
}: ChatWindowProps) {
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [menuState, setMenuState] = useState<{
    msg: ChatMessage;
    anchorX: number;
    anchorY: number;
    x: number;
    y: number;
  } | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [advancedDetailsOpen, setAdvancedDetailsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [editingGroupTitle, setEditingGroupTitle] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [pinnedIndex, setPinnedIndex] = useState(0);
  const [expandedVoiceIds, setExpandedVoiceIds] = useState<Record<string, boolean>>({});
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);
  const [mediaMenuOpen, setMediaMenuOpen] = useState(false);
  const [stickerTrayOpen, setStickerTrayOpen] = useState(false);
  const [pendingPhotoUrl, setPendingPhotoUrl] = useState<string | null>(null);
  const [voiceComposerText, setVoiceComposerText] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const draftsByChatRef = useRef<Record<string, string>>({});
  const typingTimeoutRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const members = chat.memberIds
    .map((id) => allCharacters.find((c) => c.id === id))
    .filter((x): x is CharacterCard => Boolean(x));

  const dmChar = chat.type === 'dm' ? members[0] : undefined;
  const chatTitle =
    chat.type === 'dm' && dmChar ? dmChar.alias || dmChar.name : chat.title || 'Group Chat';

  const activePersona =
    personas.find((p) => p.id === (chat.personaId || defaultPersonaId)) || personas[0];

  const pinnedMessages = chat.messages.filter((m) => m.pinned);
  const currentPinned = pinnedMessages.length > 0 ? pinnedMessages[pinnedIndex % pinnedMessages.length] : null;

  // Always scroll to bottom when opening a chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [chat.id]);

  // Only auto-scroll on new messages/typing/streaming if user is already near the bottom (lets you read older history freely)
  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom < 180) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      setShowScrollDown(false);
    } else if (chat.messages.length > 0) {
      setShowScrollDown(true);
    }
  }, [
    chat.messages.length,
    typingCharacter?.id,
    streamingState?.bubbles.length,
    streamingState?.bubbles[streamingState.bubbles.length - 1],
  ]);

  // Reset local transient UI on chat change and restore any unsent draft for that chat
  useEffect(() => {
    setDraft(draftsByChatRef.current[chat.id] || '');
    setReplyTo(null);
    setEditingId(null);
    setMenuState(null);
    setMentionQuery(null);
    setDetailsOpen(false);
    setEditingGroupTitle(false);
    setPendingPhotoUrl(null);
    setSearchOpen(false);
    setSearchQuery('');
    setLightboxUrl(null);
    setStickerTrayOpen(false);
    setMediaMenuOpen(false);
    setShowScrollDown(false);
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    onUserTypingChange(false);
    return () => {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      onUserTypingChange(false);
    };
  }, [chat.id, onUserTypingChange]);

  // Keep the composer textarea sized to its content (including after sending or switching chats)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!draft) {
      el.style.height = '40px';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(160, Math.max(40, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [draft, chat.id]);

  const isNearBottom = (el: HTMLElement) =>
    el.scrollHeight - el.scrollTop - el.clientHeight < 180;

  const handleDraftChange = (val: string) => {
    draftsByChatRef.current[chat.id] = val;
    setDraft(val);

    // Notify parent about active typing ONLY when actually typing non-empty text (never just focusing the box)
    const hasText = val.trim().length > 0;
    onUserTypingChange(hasText);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    if (hasText) {
      typingTimeoutRef.current = window.setTimeout(() => {
        onUserTypingChange(false);
      }, 3500);
    }

    // Detect @mention trigger in group chats
    if (chat.type === 'group') {
      const match = val.match(/@([^\s@]*)$/);
      setMentionQuery(match ? match[1].toLowerCase() : null);
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMentionName = (targetName: string) => {
    const replaced =
      mentionQuery !== null
        ? draft.replace(/@([^\s@]*)$/, `@${targetName} `)
        : `${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}@${targetName} `;
    draftsByChatRef.current[chat.id] = replaced;
    setDraft(replaced);
    setMentionQuery(null);
    setMentionIndex(0);
    inputRef.current?.focus();
  };

  const handleAttachPhotoFile = async (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const dataUrl = await resizeImageToDataUrl(file, 512, 'image/jpeg', 0.82).catch(
      () => undefined,
    );
    if (dataUrl) {
      setPendingPhotoUrl(dataUrl);
      inputRef.current?.focus();
    }
  };

  useEffect(() => {
    if (pendingPrivateReply) {
      setReplyTo(null);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [pendingPrivateReply]);

  const handleSend = () => {
    const text = draft.trim();
    if (!text && !pendingPhotoUrl) return;
    if (pendingPhotoUrl) {
      onSendMessage(text, replyTo?.id, {
        kind: 'photo',
        photoDataUrl: pendingPhotoUrl,
      });
      setPendingPhotoUrl(null);
    } else {
      onSendMessage(text, replyTo?.id);
    }
    draftsByChatRef.current[chat.id] = '';
    setDraft('');
    setReplyTo(null);
    setMentionQuery(null);
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    onUserTypingChange(false);
    if (inputRef.current) {
      inputRef.current.style.height = '40px';
    }
  };

  const openMessageMenu = (msg: ChatMessage, clientX: number, clientY: number) => {
    const scale = getUiScale();
    setMenuState({
      msg,
      anchorX: clientX,
      anchorY: clientY,
      x: clientX / scale,
      y: clientY / scale,
    });
  };

  // Clamp the message menu to the real rendered menu size so actions (like Delete)
  // never fall off-screen for the last message.
  useLayoutEffect(() => {
    if (!menuState) return;
    const el = menuRef.current;
    if (!el) return;
    const scale = getUiScale();
    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxVisualH = Math.max(160, vh - margin * 2);
    // offsetWidth/Height ignore the opening transform animation, so use the
    // settled layout size (converted from pre-zoom CSS px to visual pixels).
    const w = Math.min(el.offsetWidth * scale, vw - margin * 2);
    const h = Math.min(el.offsetHeight * scale, maxVisualH);
    const xVisual = Math.min(
      Math.max(margin, menuState.anchorX - w / 2),
      Math.max(margin, vw - w - margin),
    );
    const yVisual = Math.min(
      Math.max(margin, menuState.anchorY - 20),
      Math.max(margin, vh - h - margin),
    );
    const x = xVisual / scale;
    const y = yVisual / scale;
    if (Math.abs(menuState.x - x) > 0.5 || Math.abs(menuState.y - y) > 0.5) {
      setMenuState((prev) => (prev ? { ...prev, x, y } : prev));
    }
  }, [menuState]);

  const scrollToMessage = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(id);
      setTimeout(() => setHighlightedId((cur) => (cur === id ? null : cur)), 1600);
    }
  };

  const mentionOptions: { id: string; name: string; label: string; avatar?: string }[] =
    mentionQuery !== null
      ? [
          ...(members.length > 1 && 'all'.includes(mentionQuery)
            ? [{ id: '__all__', name: 'All', label: 'All (Notify everyone)' }]
            : []),
          ...members
            .filter(
              (m) =>
                m.name.toLowerCase().includes(mentionQuery) ||
                (m.alias || '').toLowerCase().includes(mentionQuery),
            )
            .map((m) => ({
              id: m.id,
              name: m.name,
              label: m.alias || m.name,
              avatar: m.avatar,
            })),
        ]
      : [];

  const dmMood = dmChar ? getMoodMeta(dmChar.mood) : null;
  const subtitleText = typingCharacter
    ? chat.type === 'group' || chat.type === 'char_dm'
      ? `${typingCharacter.alias || typingCharacter.name} is typing...`
      : 'typing...'
    : chat.type === 'group'
      ? `${members.length + 1} members`
      : chat.type === 'char_dm'
        ? 'Private DM · Observing'
        : dmMood
          ? `${dmMood.emoji} ${dmMood.label} · ${dmChar?.statusText?.trim() || 'Online'}`
          : dmChar?.statusText?.trim() || 'Online';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        position: 'relative',
      }}
    >
      {/* HEADER */}
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <button
            className="icon-btn"
            onClick={onBackMobile}
            title="Back"
            style={{ display: 'inline-flex' }}
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ minWidth: 0, flex: 1 }}>
            {chat.type === 'group' && editingGroupTitle ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="text"
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && groupTitleDraft.trim()) {
                      onUpdateChat({ title: groupTitleDraft.trim() });
                      setEditingGroupTitle(false);
                    } else if (e.key === 'Escape') {
                      setEditingGroupTitle(false);
                    }
                  }}
                  placeholder="Group name..."
                  autoFocus
                  style={{
                    background: 'var(--bg-input)',
                    border: 'none',
                    borderRadius: 6,
                    padding: '4px 8px',
                    fontSize: 'calc(14px * var(--font-scale, 1))',
                    fontWeight: 600,
                    maxWidth: 240,
                    width: '100%',
                    outline: 'none',
                  }}
                />
                <button
                  className="icon-btn primary"
                  style={{ width: 26, height: 26 }}
                  title="Save group name"
                  onClick={() => {
                    if (groupTitleDraft.trim()) {
                      onUpdateChat({ title: groupTitleDraft.trim() });
                    }
                    setEditingGroupTitle(false);
                  }}
                >
                  <Check size={14} />
                </button>
                <button
                  className="icon-btn"
                  style={{ width: 26, height: 26 }}
                  title="Cancel"
                  onClick={() => setEditingGroupTitle(false)}
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div
                className="panel-title"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: chat.type === 'group' ? 'pointer' : 'default',
                }}
                title={chat.type === 'group' ? 'Click to rename group (guides AI context)' : undefined}
                onClick={() => {
                  if (chat.type === 'group') {
                    setGroupTitleDraft(chat.title);
                    setEditingGroupTitle(true);
                  }
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{chatTitle}</span>
                {chat.type === 'group' && (
                  <Pencil size={12} style={{ opacity: 0.55, flexShrink: 0 }} />
                )}
              </div>
            )}
            <div
              className="panel-subtitle"
              style={{ color: typingCharacter ? 'var(--wechat-green)' : undefined }}
            >
              {subtitleText}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {chat.muted && (
            <button
              className="icon-btn"
              title="Chat is muted (click to unmute)"
              onClick={() =>
                onUpdateChat({
                  muted: false,
                  unmutedRecently: true,
                })
              }
            >
              <BellOff size={17} color="var(--text-muted)" />
            </button>
          )}
          <button
            className="icon-btn"
            title="Chat Info"
            onClick={() => setDetailsOpen(true)}
          >
            <MoreHorizontal size={20} />
          </button>
        </div>
      </div>

      {/* IN-CHAT SEARCH BAR */}
      {searchOpen && (
        <div>
          <div className="chat-search-bar">
            <Search size={14} color="var(--text-secondary)" />
            <input
              type="text"
              autoFocus
              placeholder="Search messages in this chat..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                flex: 1,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: 'calc(13.5px * var(--font-scale, 1))',
              }}
            />
            <button
              className="icon-btn"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
            >
              <X size={16} />
            </button>
          </div>
          {searchQuery.trim() && (
            <div className="chat-search-results">
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const hits = chat.messages
                  .filter((m) => m.content.toLowerCase().includes(q))
                  .slice(-25)
                  .reverse();
                if (hits.length === 0) {
                  return (
                    <div style={{ padding: '10px 14px', fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                      No matching messages found.
                    </div>
                  );
                }
                return hits.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="chat-search-item"
                    onClick={() => {
                      scrollToMessage(m.id);
                      setSearchOpen(false);
                      setSearchQuery('');
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'calc(11.5px * var(--font-scale, 1))' }}>
                      <strong style={{ color: 'var(--wechat-green)' }}>{m.senderName}</strong>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {formatDividerTime(m.timestamp)}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 'calc(12.5px * var(--font-scale, 1))',
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {m.content}
                    </div>
                  </button>
                ));
              })()}
            </div>
          )}
        </div>
      )}

      {/* PINNED MESSAGES BAR */}
      {currentPinned && (
        <div
          className="pinned-bar"
          onClick={() => {
            scrollToMessage(currentPinned.id);
            if (pinnedMessages.length > 1) {
              setPinnedIndex((i) => (i + 1) % pinnedMessages.length);
            }
          }}
        >
          <Pin size={13} color="var(--wechat-green)" />
          <span style={{ fontWeight: 600, fontSize: 'calc(11.5px * var(--font-scale, 1))' }}>{currentPinned.senderName}:</span>
          <span className="pinned-bar-text">{currentPinned.content}</span>
          {pinnedMessages.length > 1 && (
            <span className="pill-tag">
              {(pinnedIndex % pinnedMessages.length) + 1}/{pinnedMessages.length}
            </span>
          )}
        </div>
      )}

      {/* MESSAGES LIST */}
      <div
        className="messages-scroll"
        ref={messagesScrollRef}
        onScroll={(e) => {
          const nearBottom = isNearBottom(e.currentTarget);
          setShowScrollDown((cur) => (cur === !nearBottom ? cur : !nearBottom));
        }}
        style={(() => {
          const wp = chat.wallpaper !== undefined ? chat.wallpaper : globalWallpaper;
          if (!wp) return undefined;
          if (wp.startsWith('data:image/')) {
            return {
              backgroundImage: `linear-gradient(rgba(0,0,0,var(--wallpaper-dim, 0.32)), rgba(0,0,0,var(--wallpaper-dim, 0.32))), url(${wp})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            };
          }
          return { background: wp };
        })()}
      >
        {chat.messages.length === 0 ? (
          <div className="starter-card" style={{ background: 'transparent', border: 'none' }}>
            {chat.type === 'group' ? (
              <GroupAvatar members={members} customAvatar={chat.avatar} title={chatTitle} size={56} />
            ) : (
              <Avatar src={dmChar?.avatar} name={chatTitle} size={56} />
            )}
            <div style={{ fontWeight: 600, fontSize: 'calc(15px * var(--font-scale, 1))' }}>{chatTitle}</div>
            <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-muted)', textAlign: 'center' }}>
              {chat.type === 'dm'
                ? `You added ${chatTitle} as a contact. Say hello to start chatting.`
                : `Group chat created with ${members.length + 1} members.`}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 2 }}>
              {chat.type === 'dm' && dmChar?.first_mes?.trim() ? (
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={isGenerating}
                  onClick={() => onTriggerReply('first_mes_adapter')}
                >
                  Let {chatTitle} message first
                </button>
              ) : (
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={isGenerating}
                  onClick={() => onTriggerReply('normal')}
                >
                  {chat.type === 'group' ? 'Wave to the group' : `Wait for ${chatTitle}`}
                </button>
              )}
            </div>
          </div>
        ) : (
          chat.messages.map((msg, idx) => {
            const prev = chat.messages[idx - 1];
            const showDivider = !prev || msg.timestamp - prev.timestamp > 5 * 60 * 1000;
            const isUser = msg.senderId === 'user';
            const senderChar = isUser
              ? undefined
              : allCharacters.find((c) => c.id === msg.senderId);
            const quotedMsg = msg.replyToId
              ? chat.messages.find((m) => m.id === msg.replyToId)
              : undefined;

            // Group reactions by emoji with reactor display names
            const reactionReactors = (msg.reactions || []).reduce<Record<string, string[]>>(
              (acc, r) => {
                const who =
                  r.byId === 'user'
                    ? activePersona?.name || 'You'
                    : (() => {
                        const ch = allCharacters.find((c) => c.id === r.byId);
                        return ch ? ch.alias || ch.name : r.byId;
                      })();
                if (!acc[r.emoji]) acc[r.emoji] = [];
                if (!acc[r.emoji].includes(who)) acc[r.emoji].push(who);
                return acc;
              },
              {},
            );

            return (
              <div key={msg.id} id={`msg-${msg.id}`} style={{ display: 'flex', flexDirection: 'column' }}>
                {showDivider && (
                  <div className="time-divider">{formatDividerTime(msg.timestamp)}</div>
                )}

                {msg.senderId === 'system' ? (
                  <div
                    className="time-divider"
                    style={{
                      margin: '4px 0',
                      color: 'var(--text-secondary)',
                      fontSize: 'calc(11.5px * var(--font-scale, 1))',
                      maxWidth: '85%',
                      textAlign: 'center',
                    }}
                  >
                    {msg.content}
                  </div>
                ) : (
                <div className={`msg-row ${isUser ? 'user' : 'peer'}`}>
                  <div
                    style={{ cursor: senderChar ? 'pointer' : 'default' }}
                    title={
                      senderChar
                        ? chat.type === 'group'
                          ? `Click to @mention ${senderChar.alias || senderChar.name}`
                          : `View ${senderChar.alias || senderChar.name}`
                        : undefined
                    }
                    onClick={() => {
                      if (!senderChar) return;
                      if (chat.type === 'group') {
                        insertMentionName(senderChar.name);
                      } else {
                        onOpenCharacterEditor(senderChar);
                      }
                    }}
                  >
                    {isUser ? (
                      <Avatar src={activePersona?.avatar} name={activePersona?.name || 'You'} size={38} />
                    ) : (
                      <Avatar
                        src={senderChar?.avatar}
                        name={senderChar?.alias || msg.senderName}
                        size={38}
                      />
                    )}
                  </div>

                  <div className="msg-col">
                    {(chat.type === 'group' || chat.type === 'char_dm') && !isUser && (
                      <div className="msg-sender-label">
                        {senderChar?.alias || msg.senderName}
                      </div>
                    )}

                    <div className="msg-bubble-line">
                      {editingId === msg.id ? (
                        <div
                          style={{
                            background: 'var(--bg-surface)',
                            border: 'none',
                            borderRadius: 10,
                            padding: 8,
                            width: '100%',
                            minWidth: 220,
                          }}
                        >
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            style={{
                              width: '100%',
                              minHeight: 60,
                              background: 'transparent',
                              border: 'none',
                              outline: 'none',
                              resize: 'vertical',
                              fontSize: 'calc(14px * var(--font-scale, 1))',
                            }}
                            autoFocus
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 6 }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                if (editText.trim()) {
                                  onEditMessage(msg.id, editText.trim());
                                }
                                setEditingId(null);
                              }}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div
                            className={`msg-bubble ${highlightedId === msg.id ? 'highlighted' : ''} ${
                              msg.kind === 'sticker' ? 'sticker-only' : ''
                            }`}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              openMessageMenu(msg, e.clientX, e.clientY);
                            }}
                            onTouchStart={(e) => {
                              const touch = e.touches[0];
                              if (!touch) return;
                              const cx = touch.clientX;
                              const cy = touch.clientY;
                              if (longPressTimerRef.current) {
                                window.clearTimeout(longPressTimerRef.current);
                              }
                              longPressTimerRef.current = window.setTimeout(() => {
                                openMessageMenu(msg, cx, cy);
                              }, 420);
                            }}
                            onTouchEnd={() => {
                              if (longPressTimerRef.current) {
                                window.clearTimeout(longPressTimerRef.current);
                                longPressTimerRef.current = null;
                              }
                            }}
                            onTouchMove={() => {
                              if (longPressTimerRef.current) {
                                window.clearTimeout(longPressTimerRef.current);
                                longPressTimerRef.current = null;
                              }
                            }}
                          >
                            {msg.forwardedFrom && (
                              <div className="msg-forwarded-tag">
                                <Forward size={11} /> Forwarded from {msg.forwardedFrom}
                              </div>
                            )}
                            {quotedMsg && (
                              <div
                                className="msg-quote-box"
                                onClick={() => scrollToMessage(quotedMsg.id)}
                              >
                                <div className="msg-quote-sender">{quotedMsg.senderName}</div>
                                <div
                                  className={`msg-quote-text${
                                    showFullReply && (!msg.kind || msg.kind === 'text') ? ' full' : ''
                                  }`}
                                >
                                  {quotedMsg.content}
                                </div>
                              </div>
                            )}
                            {!quotedMsg && msg.crossChatQuote && (
                              <div className="msg-quote-box" style={{ cursor: 'default' }}>
                                <div className="msg-quote-sender">
                                  {msg.crossChatQuote.chatTitle} · {msg.crossChatQuote.senderName}
                                </div>
                                <div
                                  className={`msg-quote-text${
                                    showFullReply && (!msg.kind || msg.kind === 'text') ? ' full' : ''
                                  }`}
                                >
                                  {msg.crossChatQuote.content}
                                </div>
                              </div>
                            )}
                            {msg.kind === 'voice' ? (
                              <div>
                                <div className="voice-bubble-btn">
                                  <button
                                    type="button"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      flex: 1,
                                    }}
                                    title={playingVoiceId === msg.id ? 'Stop audio' : 'Play voice message'}
                                    onClick={() => {
                                      if (playingVoiceId === msg.id || loadingVoiceId === msg.id) {
                                        stopVoiceAudio();
                                        setPlayingVoiceId(null);
                                        setLoadingVoiceId(null);
                                        return;
                                      }
                                      playNeuralVoice({
                                        customTtsUrl: ttsBaseUrl,
                                        text: msg.content,
                                        voice: senderChar?.voiceName,
                                        speed: senderChar?.voiceRate ?? 1.0,
                                        pitch: senderChar?.voicePitch ?? 1.0,
                                        cacheKey: `${msg.id}|${ttsBaseUrl}|${senderChar?.voiceName || ''}|${senderChar?.voiceRate ?? 1.0}|${senderChar?.voicePitch ?? 1.0}|${msg.content}`,
                                        onLoading: () => setLoadingVoiceId(msg.id),
                                        onStart: () => {
                                          setLoadingVoiceId(null);
                                          setPlayingVoiceId(msg.id);
                                        },
                                        onEnd: () => {
                                          setLoadingVoiceId((cur) => (cur === msg.id ? null : cur));
                                          setPlayingVoiceId((cur) => (cur === msg.id ? null : cur));
                                        },
                                        onError: (errMsg) => onNotify(errMsg),
                                      });
                                    }}
                                  >
                                    {playingVoiceId === msg.id ? (
                                      <Square size={14} fill="currentColor" />
                                    ) : (
                                      <Volume2 size={16} />
                                    )}
                                    <span className="voice-bars" aria-hidden="true">
                                      <span style={{ height: playingVoiceId === msg.id ? 14 : 6 }} />
                                      <span style={{ height: playingVoiceId === msg.id ? 8 : 12 }} />
                                      <span style={{ height: playingVoiceId === msg.id ? 15 : 9 }} />
                                      <span style={{ height: playingVoiceId === msg.id ? 7 : 14 }} />
                                      <span style={{ height: playingVoiceId === msg.id ? 12 : 7 }} />
                                    </span>
                                    <span style={{ fontSize: '0.86em', fontWeight: 600 }}>
                                      {loadingVoiceId === msg.id
                                        ? '...'
                                        : `${msg.durationSec ?? 5}"`}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    style={{
                                      fontSize: '0.72em',
                                      opacity: 0.78,
                                      padding: '2px 5px',
                                      borderRadius: 4,
                                      background: 'rgba(128,128,128,0.16)',
                                    }}
                                    onClick={() =>
                                      setExpandedVoiceIds((prev) => ({
                                        ...prev,
                                        [msg.id]: !prev[msg.id],
                                      }))
                                    }
                                  >
                                    {expandedVoiceIds[msg.id] ? 'Hide' : 'Text'}
                                  </button>
                                </div>
                                {expandedVoiceIds[msg.id] && (
                                  <div className="voice-transcript">{msg.content}</div>
                                )}
                              </div>
                            ) : msg.kind === 'photo' ? (
                              <div className="photo-card">
                                {msg.photoDataUrl ? (
                                  <>
                                    <img
                                      src={msg.photoDataUrl}
                                      alt={msg.content || 'Photo'}
                                      className="photo-card-img"
                                      onClick={() => setLightboxUrl(msg.photoDataUrl || null)}
                                    />
                                    {msg.content.trim() && (
                                      <div style={{ fontSize: '0.93em', paddingTop: 2 }}>
                                        {msg.content}
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <div className="photo-card-placeholder">
                                    <Camera size={15} style={{ flexShrink: 0 }} />
                                    <span>{msg.content}</span>
                                  </div>
                                )}
                              </div>
                            ) : msg.kind === 'sticker' && msg.photoDataUrl ? (
                              <img
                                src={msg.photoDataUrl}
                                alt={msg.content || 'Sticker'}
                                className="sticker-img"
                                onClick={() => setLightboxUrl(msg.photoDataUrl || null)}
                              />
                            ) : (
                              renderTextWithMentions(msg.content, allCharacters, onStartDm)
                            )}
                          </div>

                          <div
                            className={`msg-hover-actions ${menuState?.msg.id === msg.id ? 'open' : ''}`}
                          >
                            <button
                              type="button"
                              className="msg-actions-trigger"
                              title="Reply"
                              onClick={() => {
                                setReplyTo(msg);
                                inputRef.current?.focus();
                              }}
                            >
                              <CornerUpLeft size={14} />
                            </button>
                            <button
                              type="button"
                              className="msg-actions-trigger"
                              title="More"
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                openMessageMenu(msg, rect.left, rect.bottom);
                              }}
                            >
                              <MoreHorizontal size={14} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Reactions */}
                    {Object.keys(reactionReactors).length > 0 && (
                      <div className="msg-reactions">
                        {Object.entries(reactionReactors).map(([emoji, names]) => {
                          const label = names.join(', ');
                          return (
                            <button
                              key={emoji}
                              className="reaction-pill"
                              data-reactors={label}
                              title={label}
                              onClick={() => onToggleReaction(msg.id, emoji)}
                            >
                              <span>{emoji}</span>
                              {names.length > 1 && <span>{names.length}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Meta row */}
                    <div className="msg-meta">
                      {msg.pinned && <Pin size={10} color="var(--wechat-green)" />}
                      <span>{formatTimeShort(msg.timestamp)}</span>
                      {msg.edited && <span>(edited)</span>}
                      {isUser &&
                        (msg.read ? (
                          <CheckCheck size={12} color="var(--wechat-green)" />
                        ) : (
                          <Check size={12} />
                        ))}
                    </div>
                  </div>
                </div>
                )}
              </div>
            );
          })
        )}

        {/* LIVE STREAMING BUBBLES */}
        {streamingState && streamingState.bubbles.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {streamingState.bubbles.map((text, idx) => {
              const isLast = idx === streamingState.bubbles.length - 1;
              return (
                <div key={`stream-${idx}`} className="msg-row peer">
                  <Avatar
                    src={streamingState.character.avatar}
                    name={streamingState.character.alias || streamingState.character.name}
                    size={38}
                  />
                  <div className="msg-col">
                    {chat.type === 'group' && idx === 0 && (
                      <div className="msg-sender-label">
                        {streamingState.character.alias || streamingState.character.name}
                      </div>
                    )}
                    <div className="msg-bubble">
                      {text}
                      {isLast && <span className="stream-cursor" />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* LIVE TYPING INDICATOR (shown when waiting for tokens or non-streaming delay) */}
        {typingCharacter && (!streamingState || streamingState.bubbles.length === 0) && (
          <div className="msg-row peer">
            <Avatar
              src={typingCharacter.avatar}
              name={typingCharacter.alias || typingCharacter.name}
              size={38}
            />
            <div className="msg-col">
              {chat.type === 'group' && (
                <div className="msg-sender-label">
                  {typingCharacter.alias || typingCharacter.name}
                </div>
              )}
              <div className="msg-bubble" style={{ padding: '9px 14px' }}>
                <div className="typing-dots">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {showScrollDown && chat.messages.length > 0 && (
        <button
          type="button"
          className="scroll-bottom-btn"
          title="Jump to latest messages"
          onClick={() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            setShowScrollDown(false);
          }}
        >
          <ArrowDown size={16} />
        </button>
      )}

      {/* COMPOSER (or Read-Only Spy Bar for Character-to-Character DMs) */}
      {chat.type === 'char_dm' ? (
        <div
          className="composer-wrap"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 14px',
          }}
        >
          <span style={{ fontSize: 'calc(12.5px * var(--font-scale, 1))', color: 'var(--text-secondary)' }}>
            👁️ Observing private chat between{' '}
            <strong>{members.map((m) => m.alias || m.name).join(' & ')}</strong>
          </span>
          {isGenerating ? (
            <button type="button" className="btn btn-danger btn-sm" onClick={onStopGeneration}>
              <Square size={12} /> Stop
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onTriggerReply('normal')}
              title="Watch them continue this private conversation"
            >
              <Sparkles size={13} /> Watch Next
            </button>
          )}
        </div>
      ) : (
      <div className="composer-wrap">
        {mentionOptions.length > 0 && (
          <div className="mention-popup">
            {mentionOptions.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                className="mention-item"
                style={
                  idx === mentionIndex
                    ? { background: 'var(--bg-hover)', color: 'var(--wechat-green)' }
                    : undefined
                }
                onMouseEnter={() => setMentionIndex(idx)}
                onClick={() => insertMentionName(opt.name)}
              >
                {opt.id === '__all__' ? (
                  <div
                    className="avatar-box"
                    style={{ width: 26, height: 26, fontSize: 'calc(11px * var(--font-scale, 1))', background: 'var(--wechat-green)' }}
                  >
                    @
                  </div>
                ) : (
                  <Avatar src={opt.avatar} name={opt.label} size={26} />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        )}

        {replyTo && (
          <div className="reply-preview-bar">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 'calc(11.5px * var(--font-scale, 1))' }}>Replying to {replyTo.senderName}</div>
              <div
                style={{
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {replyTo.content}
              </div>
            </div>
            <button className="icon-btn" onClick={() => setReplyTo(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        {!replyTo && pendingPrivateReply && (
          <div className="reply-preview-bar">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 'calc(11.5px * var(--font-scale, 1))' }}>
                Replying privately · {pendingPrivateReply.chatTitle} ({pendingPrivateReply.senderName})
              </div>
              <div
                style={{
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {pendingPrivateReply.content}
              </div>
            </div>
            <button className="icon-btn" onClick={onClearPrivateReply}>
              <X size={15} />
            </button>
          </div>
        )}

        {pendingPhotoUrl && (
          <div className="reply-preview-bar" style={{ alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
              <img
                src={pendingPhotoUrl}
                alt="Attached preview"
                style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
              />
              <div style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-secondary)' }}>
                Photo attached — add a message or press Send
              </div>
            </div>
            <button className="icon-btn" title="Remove photo" onClick={() => setPendingPhotoUrl(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            handleAttachPhotoFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {stickerTrayOpen && (
          <div className="sticker-tray">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: 'calc(12px * var(--font-scale, 1))', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Stickers ({stickers.length})
              </span>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Plus size={12} /> Add Sticker
                <input
                  type="file"
                  accept="image/png,image/webp,image/gif,image/jpeg"
                  multiple
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (!files) return;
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
                        onAddSticker({
                          id: createId('stk'),
                          name: slug,
                          dataUrl,
                          createdAt: Date.now(),
                        });
                      }
                    }
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {stickers.length === 0 ? (
              <p style={{ fontSize: 'calc(12px * var(--font-scale, 1))', color: 'var(--text-muted)', padding: '6px 0' }}>
                No stickers yet. Click &quot;Add Sticker&quot; to upload PNG, WebP, or GIF stickers.
              </p>
            ) : (
              <div className="sticker-grid">
                {stickers.map((stk) => (
                  <button
                    key={stk.id}
                    type="button"
                    className="sticker-tile"
                    title={stk.name}
                    onClick={() => {
                      onSendMessage(stk.name, replyTo?.id, {
                        kind: 'sticker',
                        photoDataUrl: stk.dataUrl,
                      });
                      setReplyTo(null);
                      setStickerTrayOpen(false);
                    }}
                  >
                    <img src={stk.dataUrl} alt={stk.name} />
                    <span>{stk.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="composer-row">
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="icon-btn composer-tool"
              title="Attach Photo or Voice"
              onClick={() => setMediaMenuOpen((o) => !o)}
            >
              <Plus size={19} />
            </button>
            {mediaMenuOpen && (
              <>
                <div className="msg-menu-backdrop" onClick={() => setMediaMenuOpen(false)} />
                <div
                  className="msg-context-menu"
                  style={{ position: 'absolute', bottom: 44, left: 0, minWidth: 185 }}
                >
                  <button
                    className="menu-item"
                    onClick={() => {
                      setMediaMenuOpen(false);
                      photoInputRef.current?.click();
                    }}
                  >
                    <Camera size={15} color="var(--info)" /> Attach Photo
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setMediaMenuOpen(false);
                      setVoiceComposerText('');
                    }}
                  >
                    <Mic size={15} color="var(--wechat-green)" /> Voice Message
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            className="icon-btn composer-tool"
            title="Stickers"
            onClick={() => setStickerTrayOpen((o) => !o)}
          >
            <Smile
              size={19}
              color={stickerTrayOpen ? 'var(--wechat-green)' : undefined}
            />
          </button>

          <textarea
            ref={inputRef}
            className="composer-input"
            rows={1}
            placeholder={
              pendingPhotoUrl
                ? 'Add a message with your photo (optional)...'
                : 'Message...'
            }
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                  const file = item.getAsFile();
                  if (file) {
                    e.preventDefault();
                    handleAttachPhotoFile(file);
                    break;
                  }
                }
              }
            }}
            onKeyDown={(e) => {
              // Keyboard navigation inside @mention popup (WeChat style)
              if (mentionOptions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionOptions.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  const chosen = mentionOptions[mentionIndex] || mentionOptions[0];
                  if (chosen) insertMentionName(chosen.name);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setMentionQuery(null);
                  return;
                }
              }

              // Atomic Backspace on "@Name " (WeChat style)
              if (e.key === 'Backspace' && chat.type === 'group') {
                const cursor = e.currentTarget.selectionStart;
                if (cursor === draft.length && cursor === e.currentTarget.selectionEnd) {
                  const atomicMatch = draft.match(/(?:^|\s)(@[^\s@]+ )$/);
                  if (atomicMatch) {
                    const token = atomicMatch[1];
                    const knownNames = ['all', ...members.map((m) => m.name.toLowerCase())];
                    const tokenName = token.slice(1).trim().toLowerCase();
                    if (knownNames.includes(tokenName)) {
                      e.preventDefault();
                      const next = draft.slice(0, draft.length - token.length);
                      draftsByChatRef.current[chat.id] = next;
                      setDraft(next);
                      return;
                    }
                  }
                }
              }

              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          {isGenerating && !draft.trim() && !pendingPhotoUrl ? (
            <button
              type="button"
              className="send-btn stop"
              onClick={onStopGeneration}
              title="Stop generating"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              disabled={!draft.trim() && !pendingPhotoUrl}
              onClick={handleSend}
              title="Send"
            >
              <Send size={16} />
            </button>
          )}
        </div>
      </div>
      )}

      {/* MESSAGE CONTEXT MENU */}
      {menuState && (
        <>
          <div className="msg-menu-backdrop" onClick={() => setMenuState(null)} />
          <div
            ref={menuRef}
            className="msg-context-menu"
            style={{
              top: menuState.y,
              left: menuState.x,
              maxHeight: Math.max(160, window.innerHeight - 20) / getUiScale(),
            }}
          >
            <div className="emoji-bar">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  className="emoji-btn"
                  onClick={() => {
                    onToggleReaction(menuState.msg.id, em);
                    setMenuState(null);
                  }}
                >
                  {em}
                </button>
              ))}
            </div>
            <button
              className="menu-item"
              onClick={() => {
                setReplyTo(menuState.msg);
                setMenuState(null);
                inputRef.current?.focus();
              }}
            >
              <CornerUpLeft size={15} /> Reply / Quote
            </button>
            {chat.type === 'group' &&
              menuState.msg.senderId !== 'user' &&
              menuState.msg.senderId !== 'system' && (
                <button
                  className="menu-item"
                  onClick={() => {
                    onReplyPrivately(menuState.msg);
                    setMenuState(null);
                  }}
                >
                  <Forward size={15} /> Reply Privately (DM)
                </button>
              )}
            <button
              className="menu-item"
              onClick={() => {
                navigator.clipboard?.writeText(menuState.msg.content);
                onNotify('Copied to clipboard');
                setMenuState(null);
              }}
            >
              <Copy size={15} /> Copy
            </button>
            <button
              className="menu-item"
              onClick={() => {
                setEditingId(menuState.msg.id);
                setEditText(menuState.msg.content);
                setMenuState(null);
              }}
            >
              <Pencil size={15} /> Edit
            </button>
            {menuState.msg.senderId !== 'user' && (
              <>
                <button
                  className="menu-item"
                  onClick={() => {
                    onRegenerateMessage(menuState.msg.id);
                    setMenuState(null);
                  }}
                >
                  <RefreshCw size={15} /> Regenerate
                </button>
                <button
                  className="menu-item"
                  onClick={() => {
                    onTriggerReply('continue', menuState.msg.id);
                    setMenuState(null);
                  }}
                >
                  <Sparkles size={15} /> Continue thought
                </button>
              </>
            )}
            <button
              className="menu-item"
              onClick={() => {
                onTogglePinMessage(menuState.msg.id);
                setMenuState(null);
              }}
            >
              <Pin size={15} /> {menuState.msg.pinned ? 'Unpin' : 'Pin message'}
            </button>
            <button
              className="menu-item"
              onClick={() => {
                onOpenForward(menuState.msg);
                setMenuState(null);
              }}
            >
              <Forward size={15} /> Forward
            </button>
            <button
              className="menu-item danger"
              onClick={() => {
                onDeleteMessage(menuState.msg.id);
                setMenuState(null);
              }}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </>
      )}

      {/* CHAT DETAILS MODAL */}
      {detailsOpen && (
        <div className="modal-backdrop" onClick={() => setDetailsOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>Chat Info</span>
              <button className="icon-btn" onClick={() => setDetailsOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {chat.type === 'group' && (
                <>
                  <div className="field">
                    <label>Group Name</label>
                    <input
                      type="text"
                      value={chat.title}
                      onChange={(e) => onUpdateChat({ title: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label>Members ({members.length + 1})</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {allCharacters.map((c) => {
                        const inGroup = chat.memberIds.includes(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            className={`btn btn-sm ${inGroup ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => {
                              if (inGroup && chat.memberIds.length <= 1) return;
                              onToggleGroupMember(c.id, !inGroup);
                            }}
                          >
                            {inGroup ? <Check size={12} /> : <UserPlus size={12} />}
                            {c.alias || c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Pin Chat to Top</div>
                </div>
                <button
                  className={`switch ${chat.pinnedChat ? 'on' : ''}`}
                  onClick={() => onUpdateChat({ pinnedChat: !chat.pinnedChat })}
                />
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Mute Notifications</div>
                  <div className="toggle-desc">
                    Silence chime, alerts &amp; Living World / idle nudges for this chat
                  </div>
                </div>
                <button
                  className={`switch ${chat.muted ? 'on' : ''}`}
                  onClick={() => {
                    if (chat.muted) {
                      onUpdateChat({ muted: false, unmutedRecently: true });
                    } else {
                      onUpdateChat({ muted: true, mutedAt: Date.now(), unmutedRecently: false });
                    }
                  }}
                />
              </div>

              <div className="field" style={{ marginTop: 12 }}>
                <label>Chat Wallpaper</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {WALLPAPER_PRESETS.map((wp) => (
                    <button
                      key={wp.id}
                      type="button"
                      title={wp.label}
                      className={`wallpaper-swatch ${(chat.wallpaper ?? '') === wp.value ? 'active' : ''}`}
                      style={{
                        background: wp.value || 'var(--bg-chat)',
                      }}
                      onClick={() =>
                        onUpdateChat({ wallpaper: wp.value || undefined })
                      }
                    />
                  ))}
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <ImageIcon size={13} /> Custom Photo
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
                        if (dataUrl) onUpdateChat({ wallpaper: dataUrl });
                      }}
                    />
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 12, marginBottom: 14, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setDetailsOpen(false);
                    setSearchOpen(true);
                  }}
                >
                  <Search size={13} /> Search Messages
                </button>
                {isGenerating ? (
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => {
                      onStopGeneration();
                      setDetailsOpen(false);
                    }}
                  >
                    <Square size={12} fill="currentColor" /> Stop Reply
                  </button>
                ) : (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      onTriggerReply('normal');
                      setDetailsOpen(false);
                    }}
                  >
                    <Play size={12} /> {chat.type === 'group' ? 'Nudge Group' : 'Nudge Reply'}
                  </button>
                )}
                {dmChar && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDetailsOpen(false);
                      onOpenCharacterEditor(dmChar);
                    }}
                  >
                    <Pencil size={13} /> Contact Profile
                  </button>
                )}
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    void askConfirm('Clear all messages in this chat?', {
                      title: 'Clear Chat',
                      confirmLabel: 'Clear Messages',
                      danger: true,
                    }).then((ok) => {
                      if (ok) {
                        onClearChat();
                        setDetailsOpen(false);
                      }
                    });
                  }}
                >
                  Clear Chat
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    void askConfirm('Delete this chat permanently?', {
                      title: 'Delete Chat',
                      confirmLabel: 'Delete',
                      danger: true,
                    }).then((ok) => {
                      if (ok) {
                        onDeleteChat();
                        setDetailsOpen(false);
                      }
                    });
                  }}
                >
                  Delete Chat
                </button>
              </div>

              {/* Collapsible Advanced / Context section so Chat Info stays clean like a real messenger */}
              <div style={{ paddingTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', justifyContent: 'space-between' }}
                  onClick={() => setAdvancedDetailsOpen((o) => !o)}
                >
                  <span>Context, Memory &amp; Advanced</span>
                  <span>{advancedDetailsOpen ? '▲' : '▼'}</span>
                </button>

                {advancedDetailsOpen && (
                  <div style={{ marginTop: 12 }}>
                    {chat.type === 'group' && (
                      <div className="field">
                        <label>Max Live Turns per Burst</label>
                        <input
                          type="number"
                          min="1"
                          max="6"
                          value={chat.groupMaxTurns ?? 3}
                          onChange={(e) =>
                            onUpdateChat({ groupMaxTurns: parseInt(e.target.value, 10) || 3 })
                          }
                        />
                      </div>
                    )}

                    <div className="field">
                      <label>Your Persona in This Chat</label>
                      <Dropdown
                        value={chat.personaId || ''}
                        options={[
                          { value: '', label: 'Default Persona' },
                          ...personas.map((p) => ({ value: p.id, label: p.name })),
                        ]}
                        onChange={(next) =>
                          onUpdateChat({ personaId: next || undefined })
                        }
                        ariaLabel="Your persona in this chat"
                      />
                    </div>

                    <div className="field">
                      <label>Current Situation / Context</label>
                      <textarea
                        placeholder="e.g. Just finished work, texting from the subway..."
                        value={chat.chatScenario}
                        onChange={(e) => onUpdateChat({ chatScenario: e.target.value })}
                        style={{ minHeight: 68 }}
                      />
                    </div>

                    <div className="field">
                      <label>Author&apos;s Note (Tone / Scene Steering — injected near latest messages)</label>
                      <textarea
                        placeholder="e.g. Keep the tone playful and teasing; slowly build tension toward tonight's meetup..."
                        value={chat.authorNote || ''}
                        onChange={(e) => onUpdateChat({ authorNote: e.target.value })}
                        style={{ minHeight: 60 }}
                      />
                    </div>

                    {dmChar && (
                      <div className="field">
                        <label>
                          Relationship with {dmChar.alias || dmChar.name}:{' '}
                          <strong>
                            {dmChar.relationshipLabel || 'Acquaintance'} (
                            {dmChar.relationshipScore ?? 50}/100)
                          </strong>
                        </label>
                        <div
                          style={{
                            height: 7,
                            borderRadius: 99,
                            background: 'var(--bg-input)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.max(0, Math.min(100, dmChar.relationshipScore ?? 50))}%`,
                              background: 'var(--wechat-green)',
                              transition: 'width 0.3s ease',
                            }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="field">
                      <label>
                        <span>Chat Memory</span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isSummarizing || isGenerating || chat.messages.length === 0}
                          onClick={onSummarizeMemory}
                        >
                          <Sparkles size={12} />
                          {isSummarizing ? 'Updating...' : 'Update Memory'}
                        </button>
                      </label>
                      <textarea
                        placeholder="Key facts, events, promises, or inside jokes remembered across the conversation..."
                        value={chat.chatMemory}
                        onChange={(e) => onUpdateChat({ chatMemory: e.target.value })}
                        style={{ minHeight: 96 }}
                      />
                      {chat.lastSummarizedAt && (
                        <span style={{ fontSize: 'calc(11px * var(--font-scale, 1))', color: 'var(--text-muted)' }}>
                          Last updated at {formatTimeShort(chat.lastSummarizedAt)}
                        </span>
                      )}
                    </div>

                    <div className="field">
                      <label>Custom Prompt Override (optional)</label>
                      <textarea
                        placeholder="Overrides the global system prompt for this chat only..."
                        value={chat.customSystemPrompt || ''}
                        onChange={(e) => onUpdateChat({ customSystemPrompt: e.target.value })}
                        style={{ minHeight: 64, fontFamily: 'monospace', fontSize: 'calc(12px * var(--font-scale, 1))' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VOICE MESSAGE COMPOSER MODAL */}
      {voiceComposerText !== null && (
        <div className="modal-backdrop" onClick={() => setVoiceComposerText(null)}>
          <div className="modal-box" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>Send Voice Message</span>
              <button className="icon-btn" onClick={() => setVoiceComposerText(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field" style={{ marginBottom: 0 }}>
                <label>What do you say in the voice note?</label>
                <textarea
                  autoFocus
                  placeholder="e.g. Heyyy just got home, you free tonight?"
                  value={voiceComposerText}
                  onChange={(e) => setVoiceComposerText(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setVoiceComposerText(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={!voiceComposerText.trim()}
                onClick={() => {
                  const text = voiceComposerText.trim();
                  if (!text) return;
                  const durationSec = Math.max(2, Math.min(59, Math.round(text.length / 13)));
                  onSendMessage(text, replyTo?.id, { kind: 'voice', durationSec });
                  setReplyTo(null);
                  setVoiceComposerText(null);
                }}
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
      {/* FULLSCREEN PHOTO LIGHTBOX */}
      {lightboxUrl && (
        <div className="lightbox-backdrop" onClick={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} alt="Full size" />
        </div>
      )}
    </div>
  );
}
