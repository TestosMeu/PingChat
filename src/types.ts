export type ThemeMode = 'dark' | 'light' | 'system';
export type AccentColor = 'emerald' | 'teal' | 'blue' | 'violet' | 'rose' | 'amber';
export type ChatFontSize = 'compact' | 'comfortable' | 'large';
export type ApiMode = 'local' | 'api';

export type MainTab = 'chats' | 'world' | 'moments' | 'contacts' | 'sessions' | 'me';

export interface CharacterCard {
  id: string;
  name: string;
  /** Optional WeChat remark / display alias */
  alias?: string;
  avatar?: string;
  description: string;
  personality: string;
  scenario: string;
  /** Preserved from imported card; NOT auto-sent on new chat */
  first_mes: string;
  mes_example: string;
  system_prompt: string;
  post_history_instructions: string;
  creator_notes: string;
  tags: string[];
  /** Custom texting style notes editable per contact */
  textingNotes?: string;
  /** Live character status shown in header (e.g. "Online", "At work", "Sleepy") */
  statusText?: string;
  /** Current tracked emotional mood (e.g. "happy", "teasing", "affectionate", "sleepy") */
  mood?: string;
  /** Optional relationship / affinity tracker with the user (0-100) */
  relationshipScore?: number;
  /** Short relationship label (e.g. "Acquaintance", "Close Friend", "Trusting", "Rival") */
  relationshipLabel?: string;
  /** Optional manual presence override */
  presence?: 'online' | 'busy' | 'away';
  /** Web Speech TTS voice settings per character */
  voiceName?: string;
  voicePitch?: number;
  voiceRate?: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserPersona {
  id: string;
  name: string;
  avatar?: string;
  bio: string;
  createdAt: number;
}

export interface MessageReaction {
  emoji: string;
  /** 'user' or characterId */
  byId: string;
}

export interface ChatMessage {
  id: string;
  /** 'user' | 'system' | characterId */
  senderId: string;
  senderName: string;
  content: string;
  timestamp: number;
  replyToId?: string;
  /** Optional quote when replying privately in DM to a specific group message */
  crossChatQuote?: {
    chatTitle: string;
    senderName: string;
    content: string;
  };
  reactions?: MessageReaction[];
  pinned?: boolean;
  /** Visual read indicator for user messages */
  read?: boolean;
  edited?: boolean;
  /** Marks messages forwarded from another chat */
  forwardedFrom?: string;
  /** Marks messages sent automatically by idle / sleep mode */
  isIdleNudge?: boolean;
  /** Message media kind: plain text, WeChat voice message, photo, or sticker */
  kind?: 'text' | 'voice' | 'photo' | 'sticker';
  /** Voice message duration in seconds */
  durationSec?: number;
  /** Optional photo or sticker data URL */
  photoDataUrl?: string;
}

export interface LoreEntry {
  id: string;
  title: string;
  /** Comma-separated trigger keywords matched on whole words */
  keywords: string[];
  content: string;
  enabled: boolean;
  /** Optional character IDs allowed to know this entry (empty = all characters) */
  characterIds?: string[];
  createdAt: number;
}

export interface StickerItem {
  id: string;
  /** Short slug/name used in UI and [[STICKER: name]] */
  name: string;
  dataUrl: string;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  type: 'dm' | 'group' | 'char_dm' | 'scene';
  /** Display name (used for groups; DMs default to character alias/name) */
  title: string;
  avatar?: string;
  /** Character IDs in this chat (1 for dm, 1+ for group) */
  memberIds: string[];
  /** Optional override of active user persona for this chat */
  personaId?: string;
  /** Editable current situation / relationship context */
  chatScenario: string;
  /** Editable long-term memory / summary injected in prompt */
  chatMemory: string;
  /** Optional Author's Note injected near the end of history to steer tone/scene */
  authorNote?: string;
  /** ID of the last message already consolidated into chatMemory */
  lastSummarizedMessageId?: string;
  /** Timestamp of last memory consolidation */
  lastSummarizedAt?: number;
  /** Optional custom system prompt override for this specific chat */
  customSystemPrompt?: string;
  messages: ChatMessage[];
  pinnedChat?: boolean;
  muted?: boolean;
  /** Timestamp when the user muted this chat */
  mutedAt?: number;
  /** Set when the user recently unmuted this chat so the character can react once */
  unmutedRecently?: boolean;
  /** Optional custom chat wallpaper (CSS background value or data URL) */
  wallpaper?: string;
  unreadCount: number;
  lastActivityAt: number;
  createdAt: number;
  /** Group-specific: max autonomous follow-up turns after user message or Play */
  groupMaxTurns?: number;
}

export interface SamplerPreset {
  id: string;
  name: string;
  temperature: number;
  top_p: number;
  min_p: number;
  top_k: number;
  rep_pen: number;
  max_tokens: number;
  /** How many recent messages to include in prompt context */
  contextMessages: number;
  stopSequences: string[];
}

export interface PromptTemplates {
  wechatSystemPrompt: string;
  bubbleSplitInstruction: string;
  bubbleDelimiter: string;
  firstMesAdapterPrompt: string;
  idleReactionPrompt: string;
  emojiReactionPrompt: string;
  groupSystemPrompt: string;
  aiCreateGroupInstruction: string;
  aiSideDmInstruction: string;
  aiRichActionsInstruction: string;
  livingWorldDmPrompt: string;
  livingWorldGroupPrompt: string;
  memorySummaryPrompt: string;
  /** System prompt used in Real World / In-Person scene rooms (e.g. Office) */
  inPersonSystemPrompt: string;
  /** Optional local addon prompt overrides */
  customModePrompt?: string;
  customModeHint?: string;
  /** Strip *actions* or (ooc) automatically if the model slips */
  stripRoleplayAsterisks: boolean;
}

export interface BehaviorSettings {
  /** Auto-trigger AI reply after user stops sending messages */
  autoReplyEnabled: boolean;
  /** Delay in milliseconds after user sends a message before AI starts generating */
  autoReplyDelayMs: number;
  /** Allow AI to trigger/deliver even while user is actively typing */
  allowInterruptWhileTyping: boolean;
  /** Stream AI tokens live into the chat bubbles */
  streamingEnabled: boolean;
  /** Play subtle typing click sounds while streaming tokens */
  typingSoundEnabled: boolean;
  /** Play a soft notification chime when a background message arrives */
  notificationSoundEnabled: boolean;
  /** Allow AI to react with emojis to user/member messages via [[REACT: 😂]] */
  aiEmojiReactionsEnabled: boolean;
  /** Allow simulated WeChat voice messages & photo cards via [[VOICE: ...]] / [[PHOTO: ...]] */
  richMediaEnabled: boolean;
  /** Send uploaded photos directly as multimodal image_url to KoboldCpp (requires mmproj/vision) */
  visionEnabled: boolean;
  /** Track and display live character status/mood in header */
  dynamicStatusEnabled: boolean;
  /** Autonomous Living World heartbeat: spontaneous DMs & background group chatter */
  livingWorldEnabled: boolean;
  /** Average minutes between autonomous Living World events */
  livingWorldIntervalMinutes: number;
  /** Allow characters to spontaneously text you in DM */
  livingWorldAllowSpontaneousDm: boolean;
  /** Allow group members to start short chats with each other on their own */
  livingWorldAllowGroupChatter: boolean;
  /** Simulate realistic typing speed between multi-bubble deliveries */
  realisticTypingDelay: boolean;
  /** Base typing delay per bubble in ms */
  bubbleDelayMinMs: number;
  bubbleDelayMaxMs: number;
  /** Idle / no-reply reaction timer */
  idleReactionEnabled: boolean;
  /** Allow characters in other (background) chats to message you while you are in another chat */
  idleBackgroundChats: boolean;
  /** Seconds of user silence after AI's last message before AI reacts */
  idleReactionSeconds: number;
  /** Max consecutive idle nudges before waiting for user */
  idleMaxNudges: number;
  /** Time window in hours for the autonomous 2-message cap (allows fresh check-ins later in the day) */
  autonomousWindowHours: number;
  /** Allow characters to react when you add an emoji reaction to a message */
  reactToEmojiEnabled: boolean;
  /** Share recent context between a character's DM and Groups they belong to */
  crossChatAwarenessEnabled: boolean;
  /** Max recent messages pulled per related chat for cross-chat awareness */
  crossChatMaxMessages: number;
  /** Allow characters to autonomously create a new group chat via [[CREATE_GROUP: ...]] */
  allowAiCreateGroup: boolean;
  /** Allow characters in a group chat to send you a private DM via [[SEND_DM: ...]] */
  allowAiSideDm: boolean;
  /** Automatically summarize older messages into chatMemory as conversation grows */
  autoSummarizeEnabled: boolean;
  /** Trigger auto-summary after this many unsummarized messages accumulate */
  autoSummarizeEvery: number;
  /** Default max turns in group chat per burst */
  defaultGroupMaxTurns: number;
}

export interface ApiPreset {
  id: string;
  name: string;
  providerId?: string;
  mode?: ApiMode;
  koboldUrl: string;
  apiKey?: string;
  modelName?: string;
}

export interface AppSettings {
  theme: ThemeMode;
  /** Accent color used across buttons, highlights and your own chat bubbles */
  accentColor?: AccentColor;
  /** Chat message bubble text size override (ignores global Text Size) */
  chatFontSize?: ChatFontSize;
  /** Global UI scale percentage (80-140, default 100) */
  uiScale?: number;
  /** Global text scale percentage (80-140, default 100) */
  textScale?: number;
  /** Show complete quoted reply text on text messages instead of compact one-line preview */
  showFullReply?: boolean;
  /** Global default chat wallpaper (CSS background value or data URL) */
  wallpaper?: string;
  /** Darkening overlay percentage (0-70) applied to uploaded photo wallpapers */
  wallpaperDim?: number;
  /** Allow browser / service-worker notifications for background chats */
  notificationsEnabled?: boolean;
  /** Global Do Not Disturb mode (pauses Living World, background idle & notification chimes) */
  doNotDisturb?: boolean;
  /** Temporary Lively Mode boost: more active group exchanges & faster autonomous chatter */
  livelyMode?: boolean;
  /** Optional local mode toggle (only rendered if a local addon is installed) */
  customModeEnabled?: boolean;
  /** Local vs hosted API provider group */
  apiMode?: ApiMode;
  /** Selected provider preset id */
  providerId?: string;
  /** Saved API connection presets */
  apiPresets?: ApiPreset[];
  /** Active saved API connection preset id */
  activeApiPresetId?: string;
  /** Base URL for KoboldCpp or any OpenAI-compatible API (default '/kobold' via Vite proxy) */
  koboldUrl: string;
  /** Optional Bearer API key (leave blank for local KoboldCpp / Ollama / LM Studio) */
  apiKey?: string;
  /** Optional model name override (leave blank for KoboldCpp default) */
  modelName?: string;
  /** Optional separate Kokoro TTS base URL (blank = uses built-in Edge Neural TTS) */
  ttsUrl?: string;
  activePresetId: string;
  activePersonaId: string;
  presets: SamplerPreset[];
  prompts: PromptTemplates;
  behavior: BehaviorSettings;
}

export interface MomentComment {
  id: string;
  authorId: string;
  authorName: string;
  content: string;
  timestamp: number;
}

export interface MomentPost {
  id: string;
  authorId: string;
  authorName: string;
  content: string;
  photoCaption?: string;
  photoDataUrl?: string;
  mood?: string;
  kind?: 'moment' | 'diary';
  likes: string[];
  comments: MomentComment[];
  timestamp: number;
}

export interface CharacterLiveState {
  mood?: string;
  statusText?: string;
  presence?: 'online' | 'busy' | 'away';
  relationshipScore?: number;
  relationshipLabel?: string;
}

export interface RpSession {
  id: string;
  name: string;
  description?: string;
  /** Character IDs enabled in this session (empty = all characters in library) */
  characterIds: string[];
  /** Isolated DMs and group chats belonging to this session */
  chats: ChatSession[];
  /** Isolated WeChat Moments & Diary posts belonging to this session */
  moments?: MomentPost[];
  /** Per-character saved mood/status/presence/relationship for this session */
  characterStates?: Record<string, CharacterLiveState>;
  /** Optional persona remembered for this session */
  activePersonaId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AppState {
  version: number;
  updatedAt: number;
  characters: CharacterCard[];
  personas: UserPersona[];
  chats: ChatSession[];
  moments?: MomentPost[];
  sessions?: RpSession[];
  activeSessionId?: string;
  lorebook: LoreEntry[];
  stickers: StickerItem[];
  settings: AppSettings;
}
