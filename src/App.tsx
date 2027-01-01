import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Compass, Layers, MessageCircle, Settings, Users } from './components/icons';
import { Avatar } from './components/Avatar';
import { ChatList } from './components/ChatList';
import { ChatWindow } from './components/ChatWindow';
import { ContactsView } from './components/ContactsView';
import { CharacterEditorModal, CreateGroupModal, ForwardModal } from './components/Modals';
import { ConfirmHost } from './components/ConfirmDialog';
import { PromptHost } from './components/PromptDialog';
import { MomentsView } from './components/MomentsView';
import { SessionsView } from './components/SessionsView';
import { SettingsView } from './components/SettingsView';
import { WorldView } from './components/WorldView';
import { createDefaultState } from './defaults';
import {
  checkKoboldModel,
  cleanAndSplitBubbles,
  extractAiActions,
  generateChatCompletion,
  generateChatCompletionStream,
  isIdleSkipResponse,
  parseNaturalMediaBubble,
  type AiParsedAction,
} from './services/kobold';
import {
  buildConversationMessages,
  buildMemorySummaryMessages,
  buildMomentCommentMessages,
  buildMomentPostMessages,
  buildMoodStatusMessages,
  buildUnifiedActionRouterMessages,
  computeBubbleTypingDelay,
  isGroupTopicHot,
  pickGroupSpeakerQueue,
  shouldRunActionRouter,
} from './services/promptBuilder';
import {
  exportStateAsJsonFile,
  fetchServerStateVersion,
  importStateFromJsonFile,
  loadAppState,
  saveAppState,
  subscribeStateSync,
} from './services/storage';
import type {
  AppSettings,
  AppState,
  CharacterCard,
  CharacterLiveState,
  ChatMessage,
  ChatSession,
  LoreEntry,
  MainTab,
  MomentComment,
  MomentPost,
  RpSession,
  StickerItem,
  UserPersona,
} from './types';
import { parseCharacterCardFile } from './utils/cardParser';
import { createId } from './utils/id';
import { getLocalModeAddon } from './utils/localAddon';
import { applyAppearance } from './utils/appearance';
import {
  playNotificationChime,
  playTypingTick,
  registerNotificationServiceWorker,
  sendBrowserNotification,
  unlockAudio,
} from './utils/sound';

function countTrailingIdleMessages(messages: ChatMessage[], windowHours = 2): number {
  const cutoff = Date.now() - Math.max(0.5, windowHours) * 3_600_000;
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].isIdleNudge) {
      if (messages[i].timestamp >= cutoff) {
        count++;
      }
    } else {
      break;
    }
  }
  return count;
}

/**
 * Computes an adaptive idle threshold based on how much text the character(s)
 * just sent since the user's last reply (~18 chars/sec reading speed, capped at +90s),
 * plus a natural breathing margin if this is the 2nd consecutive idle follow-up.
 */
function computeEffectiveIdleSeconds(
  messages: ChatMessage[],
  baseSeconds: number,
  trailingIdleCount: number,
): number {
  let unreadCharCount = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].senderId === 'user') break;
    unreadCharCount += messages[i].content.length;
  }

  // ~18 chars/sec (~215 WPM comfortable phone reading speed), capped at +90s
  const readingBufferSec = Math.min(90, Math.round(unreadCharCount / 18));
  const secondNudgeFactor = trailingIdleCount > 0 ? 2.75 : 1;
  return Math.round((baseSeconds + readingBufferSec) * secondNudgeFactor);
}

function shouldConsiderIdleForMessage(lastMsg: ChatMessage): boolean {
  const text = lastMsg.content.trim().toLowerCase();
  if (!text) return false;
  // Never trigger idle after natural closings or tiny passive acknowledgements
  if (
    /^(ok|okay|k|kk|lol|lmao|haha+|hehe+|nice|cool|true|yeah|yep|yup|nah|nope|bet|gn|goodnight|good night|night|bye|cya|see ya|ttyl|talk later|brb|gtg)[\s!.?~]*$/i.test(
      text,
    ) ||
    /\b(good\s*night|going to sleep|gonna sleep|talk later|see you tomorrow|catch you later|ttyl|bye+)\b/i.test(
      text,
    )
  ) {
    return false;
  }
  // Questions or direct hooks have a moderate chance (~45%); plain statements are rare (~15%)
  const hasQuestion = text.includes('?');
  const probability = hasQuestion ? 0.45 : 0.15;
  return Math.random() < probability;
}

function captureCharacterStates(
  characters: CharacterCard[],
): Record<string, CharacterLiveState> {
  const out: Record<string, CharacterLiveState> = {};
  for (const ch of characters) {
    if (
      ch.mood ||
      ch.statusText ||
      (ch.presence && ch.presence !== 'online') ||
      typeof ch.relationshipScore === 'number' ||
      ch.relationshipLabel
    ) {
      out[ch.id] = {
        mood: ch.mood || '',
        statusText: ch.statusText || '',
        presence: ch.presence || 'online',
        relationshipScore: ch.relationshipScore,
        relationshipLabel: ch.relationshipLabel,
      };
    }
  }
  return out;
}

function getActiveSession(s: AppState): RpSession | undefined {
  if (!s.sessions || s.sessions.length === 0) return undefined;
  return s.sessions.find((sess) => sess.id === s.activeSessionId) || s.sessions[0];
}

function getSessionCharacters(s: AppState): CharacterCard[] {
  const activeSess = getActiveSession(s);
  if (!activeSess) return s.characters;
  const set = new Set(activeSess.characterIds);
  return s.characters.filter((c) => set.has(c.id));
}

function getSessionVisibleChats(s: AppState): ChatSession[] {
  const activeSess = getActiveSession(s);
  if (!activeSess) return s.chats.filter((c) => c.type !== 'scene');
  const set = new Set(activeSess.characterIds);
  return s.chats.filter((chat) => {
    if (chat.type === 'scene') return false;
    return chat.memberIds.some((id) => set.has(id));
  });
}

function createDefaultOfficeScene(): ChatSession {
  const now = Date.now();
  return {
    id: createId('scene'),
    type: 'scene',
    title: 'Office',
    memberIds: [],
    chatScenario:
      "The Manager's office — a cozy workspace with glowing monitors, a spare couch and chairs, a coffee machine, and a door anyone can knock on or walk through.",
    chatMemory: '',
    messages: [],
    unreadCount: 0,
    lastActivityAt: now,
    createdAt: now,
  };
}

function syncActiveSessionIntoState(s: AppState): AppState {
  if (!s.sessions || s.sessions.length === 0) return s;
  const activeId = s.activeSessionId || s.sessions[0].id;
  const charStates = captureCharacterStates(s.characters);
  return {
    ...s,
    sessions: s.sessions.map((sess) =>
      sess.id === activeId
        ? {
            ...sess,
            chats: s.chats,
            moments: s.moments || [],
            characterStates: charStates,
            activePersonaId: s.settings.activePersonaId,
            updatedAt: s.updatedAt || Date.now(),
          }
        : sess,
    ),
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

export default function App() {
  const [state, setState] = useState<AppState>(createDefaultState);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>('chats');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [koboldStatus, setKoboldStatus] = useState<{
    online: boolean;
    model: string | null;
    error?: string;
  }>({
    online: false,
    model: null,
  });

  // Live typing / generation state per chat
  const [typingCharByChat, setTypingCharByChat] = useState<Record<string, CharacterCard | null>>({});
  const [streamingByChat, setStreamingByChat] = useState<
    Record<string, { character: CharacterCard; bubbles: string[] } | null>
  >({});
  const [generatingChats, setGeneratingChats] = useState<Record<string, boolean>>({});
  const [summarizingChats, setSummarizingChats] = useState<Record<string, boolean>>({});
  const [generatingMoment, setGeneratingMoment] = useState(false);

  // Modals & notifications
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [editingCharacter, setEditingCharacter] = useState<CharacterCard | 'new' | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null);
  const [pendingPrivateReply, setPendingPrivateReply] = useState<{
    targetChatId: string;
    quote: { chatTitle: string; senderName: string; content: string };
  } | null>(null);
  const [toast, setToast] = useState<{ text: string; chatId?: string } | null>(null);

  // Refs for timers, aborts & latest state access inside async loops
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  const activeTabRef = useRef<MainTab>(activeTab);
  activeTabRef.current = activeTab;

  const activeChatIdRef = useRef<string | null>(activeChatId);
  activeChatIdRef.current = activeChatId;

  const activeSceneIdRef = useRef<string | null>(activeSceneId);
  activeSceneIdRef.current = activeSceneId;

  const userTypingChatIdRef = useRef<string | null>(null);
  const autoReplyTimersRef = useRef<Record<string, number>>({});
  const emojiTimersRef = useRef<Record<string, number>>({});
  const abortControllersRef = useRef<Record<string, AbortController>>({});
  const backgroundGenChatIdsRef = useRef<Set<string>>(new Set());
  const abortBackgroundGenerations = useCallback((exceptChatId?: string) => {
    for (const bgChatId of Array.from(backgroundGenChatIdsRef.current)) {
      if (bgChatId === exceptChatId) continue;
      const ctrl = abortControllersRef.current[bgChatId];
      if (ctrl) {
        ctrl.abort();
      }
      backgroundGenChatIdsRef.current.delete(bgChatId);
    }
  }, []);
  const summarizingRef = useRef<Record<string, boolean>>({});
  const moodRefreshCounterRef = useRef<Record<string, number>>({});
  const idleNudgeCountRef = useRef<Record<string, number>>({});
  const idleCheckedMsgIdRef = useRef<Record<string, string>>({});
  const lastGlobalIdleAtRef = useRef<number>(0);
  const pendingUserMsgsRef = useRef<Record<string, ChatMessage[]>>({});
  const lastPromptBuiltAtRef = useRef<Record<string, number>>({});
  const skipNextSaveRef = useRef<boolean>(false);
  const lastServerVersionRef = useRef<number>(0);
  const triggerReplyRef = useRef<
    | ((
        chatId: string,
        mode?:
          | 'normal'
          | 'first_mes_adapter'
          | 'idle_reaction'
          | 'emoji_reaction'
          | 'living_world'
          | 'continue',
      ) => Promise<void>)
    | null
  >(null);

  const showToast = useCallback((text: string, chatId?: string) => {
    const next = { text, chatId };
    setToast(next);
    window.setTimeout(() => {
      setToast((cur) => (cur === next ? null : cur));
    }, chatId ? 6500 : 3200);
  }, []);

  // Load persisted state from shared server storage (data/state.json)
  useEffect(() => {
    loadAppState().then(({ state: loaded, source }) => {
      if (source === 'server') {
        lastServerVersionRef.current = loaded.updatedAt || 0;
      }
      setState(loaded);
      setHydrated(true);
    });
  }, []);

  // Real-time PC <-> Mobile sync via SSE (/api/state/events) + lightweight 2.5s version poll + focus/visibility
  useEffect(() => {
    if (!hydrated) return;
    let fetching = false;

    const pullLatestFromServer = (minVersion = 0) => {
      if (fetching) return;
      if (Object.values(abortControllersRef.current).length > 0) return;
      if (minVersion > 0 && minVersion <= lastServerVersionRef.current) return;
      fetching = true;
      loadAppState()
        .then(({ state: loaded, source }) => {
          if (source === 'server' && loaded.updatedAt > lastServerVersionRef.current) {
            lastServerVersionRef.current = loaded.updatedAt;
            skipNextSaveRef.current = true;
            setState(loaded);
          }
        })
        .finally(() => {
          fetching = false;
        });
    };

    const unsubscribe = subscribeStateSync((remoteUpdatedAt) => {
      pullLatestFromServer(remoteUpdatedAt);
    });

    // Fallback poll (25-byte /api/state/version) so iOS Safari stays synced even if SSE is paused
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Object.values(abortControllersRef.current).length > 0) return;
      fetchServerStateVersion().then((v) => {
        if (v > lastServerVersionRef.current) {
          pullLatestFromServer(v);
        }
      });
    }, 2500);

    const onFocus = () => pullLatestFromServer();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') pullLatestFromServer();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsubscribe();
      window.clearInterval(pollId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [hydrated]);

  // Apply theme, accent color, chat typography and wallpaper dimming to the document root
  useEffect(() => {
    const apply = () => applyAppearance(state.settings);
    apply();
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (state.settings.theme === 'system') applyAppearance(state.settings);
    };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [
    state.settings.theme,
    state.settings.accentColor,
    state.settings.chatFontSize,
    state.settings.uiScale,
    state.settings.textScale,
    state.settings.wallpaperDim,
  ]);

  // Ensure every session always has at least the default "Office" real-world scene
  useEffect(() => {
    if (!hydrated) return;
    const hasScene = state.chats.some((c) => c.type === 'scene');
    if (!hasScene) {
      const office = createDefaultOfficeScene();
      setState((prev) =>
        prev.chats.some((c) => c.type === 'scene')
          ? prev
          : { ...prev, chats: [...prev.chats, office], updatedAt: Date.now() },
      );
      setActiveSceneId((cur) => cur || office.id);
    } else if (!activeSceneId) {
      const firstScene = state.chats.find((c) => c.type === 'scene');
      if (firstScene) setActiveSceneId(firstScene.id);
    }
  }, [hydrated, state.chats, activeSceneId]);

  // Automatically clear unread badge whenever user is actively viewing a chat or scene
  useEffect(() => {
    if (!hydrated) return;
    const viewingId =
      activeTab === 'chats' ? activeChatId : activeTab === 'world' ? activeSceneId : null;
    if (!viewingId) return;
    const target = stateRef.current.chats.find((c) => c.id === viewingId);
    if (target && target.unreadCount > 0) {
      setState((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        chats: prev.chats.map((c) => (c.id === viewingId ? { ...c, unreadCount: 0 } : c)),
      }));
    }
  }, [hydrated, activeTab, activeChatId, activeSceneId, state.chats]);

  // Fast debounced save to server/localStorage with optimistic concurrency (409 conflict protection)
  useEffect(() => {
    if (!hydrated) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      const localSnapshot = syncActiveSessionIntoState(state);
      saveAppState(localSnapshot, lastServerVersionRef.current).then((res) => {
        if (res.ok && res.updatedAt && res.updatedAt > lastServerVersionRef.current) {
          lastServerVersionRef.current = res.updatedAt;
        } else if (res.conflict) {
          // Another device saved newer changes! Pull server state and merge any unsaved local messages
          loadAppState().then(({ state: serverState, source }) => {
            if (source !== 'server') return;
            lastServerVersionRef.current = serverState.updatedAt || 0;
            // Merge any locally-created messages (by unique msg.id) that don't exist on server yet
            let hadLocalOnlyMsgs = false;
            const mergedChats = serverState.chats.map((sc) => {
              const lc = localSnapshot.chats.find((c) => c.id === sc.id);
              if (!lc) return sc;
              const serverMsgIds = new Set(sc.messages.map((m) => m.id));
              const localOnly = lc.messages.filter(
                (m) => !serverMsgIds.has(m.id) && m.timestamp > serverState.updatedAt - 15_000,
              );
              if (localOnly.length === 0) return sc;
              hadLocalOnlyMsgs = true;
              const combined = [...sc.messages, ...localOnly].sort(
                (a, b) => a.timestamp - b.timestamp,
              );
              return {
                ...sc,
                messages: combined,
                lastActivityAt: Math.max(
                  sc.lastActivityAt,
                  combined[combined.length - 1]?.timestamp || 0,
                ),
              };
            });
            const nextState: AppState = { ...serverState, chats: mergedChats };
            if (!hadLocalOnlyMsgs) {
              skipNextSaveRef.current = true;
            }
            setState(nextState);
          });
        }
      });
    }, 150);
    return () => window.clearTimeout(t);
  }, [state, hydrated]);

  // Check LLM backend status on boot & when URL/key changes
  const testKobold = useCallback(async (logResult = false) => {
    const res = await checkKoboldModel(
      stateRef.current.settings.koboldUrl,
      stateRef.current.settings.apiKey,
      logResult ? 'Connection test' : undefined,
    );
    setKoboldStatus(res);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    testKobold();
    const interval = window.setInterval(testKobold, 25_000);
    return () => window.clearInterval(interval);
  }, [hydrated, state.settings.koboldUrl, state.settings.apiKey, testKobold]);

  // Helper to update state with fresh updatedAt
  const updateState = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      return { ...next, updatedAt: Date.now() };
    });
  }, []);

  const updateChatById = useCallback(
    (chatId: string, updater: (chat: ChatSession) => ChatSession) => {
      updateState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) => (c.id === chatId ? updater(c) : c)),
      }));
    },
    [updateState],
  );

  // Register service worker for notifications and route notification taps to the right chat
  useEffect(() => {
    void registerNotificationServiceWorker();
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; chatId?: string } | null;
      if (data?.type !== 'PINGCHAT_OPEN_CHAT' || !data.chatId) return;
      const chatId = data.chatId;
      if (!stateRef.current.chats.some((c) => c.id === chatId)) return;
      setActiveTab('chats');
      setActiveChatId(chatId);
      updateChatById(chatId, (c) => ({ ...c, unreadCount: 0 }));
    };
    navigator.serviceWorker.addEventListener('message', onWorkerMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onWorkerMessage);
  }, [updateChatById]);

  // Open a chat when launched from a notification link (?openChat=...)
  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams(window.location.search);
    const chatId = params.get('openChat');
    if (!chatId) return;
    if (stateRef.current.chats.some((c) => c.id === chatId)) {
      setActiveTab('chats');
      setActiveChatId(chatId);
      updateChatById(chatId, (c) => ({ ...c, unreadCount: 0 }));
    }
    params.delete('openChat');
    const qs = params.toString();
    try {
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`,
      );
    } catch {
      // ignore history failures in restricted WebViews
    }
  }, [hydrated, updateChatById]);

  // Stop any running generation for a chat
  const stopGeneration = useCallback((chatId: string) => {
    const ctrl = abortControllersRef.current[chatId];
    if (ctrl) {
      ctrl.abort();
      delete abortControllersRef.current[chatId];
    }
    if (autoReplyTimersRef.current[chatId]) {
      window.clearTimeout(autoReplyTimersRef.current[chatId]);
      delete autoReplyTimersRef.current[chatId];
    }
    if (emojiTimersRef.current[chatId]) {
      window.clearTimeout(emojiTimersRef.current[chatId]);
      delete emojiTimersRef.current[chatId];
    }
    delete pendingUserMsgsRef.current[chatId];
    setTypingCharByChat((prev) => ({ ...prev, [chatId]: null }));
    setStreamingByChat((prev) => ({ ...prev, [chatId]: null }));
    setGeneratingChats((prev) => ({ ...prev, [chatId]: false }));
  }, []);

  // Execute autonomous AI actions ([[CREATE_GROUP]], [[SEND_GROUP]], [[SEND_DM]], [[REACT]], [[VOICE]], [[PHOTO]], [[STATUS]])
  const executeAiActions = useCallback(
    (actions: AiParsedAction[], actor: CharacterCard, sourceChatId: string) => {
      if (actions.length === 0) return;
      const cur = stateRef.current;

      const notifyBackground = (title: string, preview: string, targetChatId: string) => {
        const targetChat = stateRef.current.chats.find((c) => c.id === targetChatId);
        if (targetChat?.muted || stateRef.current.settings.doNotDisturb) return;
        showToast(`${title}: ${preview}`, targetChatId);
        if (stateRef.current.settings.behavior.notificationSoundEnabled) {
          playNotificationChime();
        }
        if (stateRef.current.settings.notificationsEnabled !== false) {
          sendBrowserNotification(title, preview, {
            chatId: targetChatId,
            tag: `pingchat-chat-${targetChatId}`,
            onClick: () => {
              setActiveTab('chats');
              setActiveChatId(targetChatId);
              updateChatById(targetChatId, (c) => ({ ...c, unreadCount: 0 }));
            },
          });
        }
      };

      for (const action of actions) {
        if (action.type === 'react' && cur.settings.behavior.aiEmojiReactionsEnabled) {
          updateChatById(sourceChatId, (c) => {
            // Find the latest message NOT from this actor to react to
            let targetIdx = -1;
            for (let i = c.messages.length - 1; i >= 0; i--) {
              if (c.messages[i].senderId !== actor.id && c.messages[i].senderId !== 'system') {
                targetIdx = i;
                break;
              }
            }
            if (targetIdx === -1) return c;
            const target = c.messages[targetIdx];
            const existing = target.reactions || [];
            if (existing.some((r) => r.emoji === action.emoji && r.byId === actor.id)) {
              return c;
            }
            const updatedMsg: ChatMessage = {
              ...target,
              reactions: [...existing, { emoji: action.emoji, byId: actor.id }],
            };
            const nextMsgs = [...c.messages];
            nextMsgs[targetIdx] = updatedMsg;
            return { ...c, messages: nextMsgs };
          });
        } else if (action.type === 'voice' && cur.settings.behavior.richMediaEnabled) {
          const now = Date.now();
          const msg: ChatMessage = {
            id: createId('msg'),
            senderId: actor.id,
            senderName: actor.alias || actor.name,
            content: action.transcript,
            kind: 'voice',
            durationSec: action.durationSec,
            timestamp: now,
          };
          updateChatById(sourceChatId, (c) => ({
            ...c,
            messages: [...c.messages, msg],
            lastActivityAt: now,
            unreadCount: activeChatIdRef.current === sourceChatId ? 0 : c.unreadCount + 1,
          }));
          if (activeChatIdRef.current !== sourceChatId) {
            notifyBackground(actor.alias || actor.name, `[Voice ${action.durationSec}"]`, sourceChatId);
          }
        } else if (action.type === 'photo' && cur.settings.behavior.richMediaEnabled) {
          const now = Date.now();
          const msg: ChatMessage = {
            id: createId('msg'),
            senderId: actor.id,
            senderName: actor.alias || actor.name,
            content: action.description,
            kind: 'photo',
            timestamp: now,
          };
          updateChatById(sourceChatId, (c) => ({
            ...c,
            messages: [...c.messages, msg],
            lastActivityAt: now,
            unreadCount: activeChatIdRef.current === sourceChatId ? 0 : c.unreadCount + 1,
          }));
          if (activeChatIdRef.current !== sourceChatId) {
            notifyBackground(actor.alias || actor.name, `[Photo] ${action.description}`, sourceChatId);
          }
        } else if (action.type === 'status' && cur.settings.behavior.dynamicStatusEnabled) {
          updateState((prev) => ({
            ...prev,
            characters: prev.characters.map((ch) =>
              ch.id === actor.id ? { ...ch, statusText: action.status } : ch,
            ),
          }));
        } else if (action.type === 'mood' && cur.settings.behavior.dynamicStatusEnabled) {
          updateState((prev) => ({
            ...prev,
            characters: prev.characters.map((ch) =>
              ch.id === actor.id ? { ...ch, mood: action.mood } : ch,
            ),
          }));
        } else if (action.type === 'relationship' && cur.settings.behavior.dynamicStatusEnabled) {
          updateState((prev) => ({
            ...prev,
            characters: prev.characters.map((ch) => {
              if (ch.id !== actor.id) return ch;
              const curScore = typeof ch.relationshipScore === 'number' ? ch.relationshipScore : 50;
              const nextScore = Math.max(0, Math.min(100, curScore + action.delta));
              return {
                ...ch,
                relationshipScore: nextScore,
                ...(action.label ? { relationshipLabel: action.label } : {}),
              };
            }),
          }));
        } else if (action.type === 'sticker' && cur.settings.behavior.richMediaEnabled) {
          const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '');
          const tokens = (s: string) =>
            s
              .trim()
              .toLowerCase()
              .split(/[\s_-]+/)
              .filter((t) => t.length >= 2);
          const qRaw = action.name.trim().toLowerCase();
          const qNorm = norm(qRaw);
          const qTokens = tokens(qRaw);

          const match =
            cur.stickers.find((s) => s.name.trim().toLowerCase() === qRaw) ||
            cur.stickers.find((s) => norm(s.name) === qNorm) ||
            cur.stickers.find(
              (s) => norm(s.name).includes(qNorm) || qNorm.includes(norm(s.name)),
            ) ||
            cur.stickers.find((s) => {
              const sTokens = tokens(s.name);
              return qTokens.some((qt) => sTokens.includes(qt));
            });
          if (match) {
            const now = Date.now();
            const msg: ChatMessage = {
              id: createId('msg'),
              senderId: actor.id,
              senderName: actor.alias || actor.name,
              content: match.name,
              kind: 'sticker',
              photoDataUrl: match.dataUrl,
              timestamp: now,
            };
            updateChatById(sourceChatId, (c) => ({
              ...c,
              messages: [...c.messages, msg],
              lastActivityAt: now,
              unreadCount: activeChatIdRef.current === sourceChatId ? 0 : c.unreadCount + 1,
            }));
            if (activeChatIdRef.current !== sourceChatId) {
              notifyBackground(actor.alias || actor.name, `[Sticker: ${match.name}]`, sourceChatId);
            }
          }
        } else if (action.type === 'create_group' && cur.settings.behavior.allowAiCreateGroup) {
          const matchedIds = new Set<string>([actor.id]);
          for (const rawName of action.memberNames) {
            const q = rawName.trim().toLowerCase();
            if (!q || /\b(not|except|without|no|sem|menos|tirando)\b/i.test(q)) continue;
            const found = cur.characters.find(
              (c) =>
                c.name.toLowerCase() === q ||
                (c.alias && c.alias.toLowerCase() === q) ||
                c.name.toLowerCase().includes(q) ||
                (c.alias && c.alias.toLowerCase().includes(q)),
            );
            if (found) matchedIds.add(found.id);
          }

          // Guardrail: exclude any character explicitly marked as excluded in the latest user request
          // or in the group's own initialMessage (e.g. "without Gojo", "don't add Gojo", "surprise party for Gojo")
          const sourceChat = stateRef.current.chats.find((c) => c.id === sourceChatId);
          const lastUserText =
            [...(sourceChat?.messages || [])]
              .reverse()
              .find((m) => m.senderId === 'user')?.content || '';
          const exclusionScan = `${lastUserText}\n${action.initialMessage || ''}`;
          for (const ch of cur.characters) {
            if (ch.id === actor.id || !matchedIds.has(ch.id)) continue;
            const namesToCheck = [ch.name, ch.alias]
              .filter((n): n is string => Boolean(n && n.trim().length >= 2))
              .map((n) => n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
            const excluded = namesToCheck.some((esc) =>
              new RegExp(
                `(?:don'?t|do\\s+not|without|except|exclude|not\\s+including|leave\\s+out|no\\s+|sem\\s+(?:o|a)?\\s*|menos\\s+(?:o|a)?\\s*|n[aã]o\\s+(?:adiciona|coloca|bota|inclui)[a-z]*\\s+(?:o|a)?\\s*|surprise\\s+(?:party\\s+)?for\\s+|festa\\s+surpresa\\s+(?:pro|pra|para\\s+o|para\\s+a)\\s+|add\\s+${esc}\\s+later|coloca[r]?\\s+(?:o|a)?\\s*${esc}\\s+depois)[\\s\\S]{0,24}\\b${esc}\\b|\\b${esc}\\b[\\s\\S]{0,24}(?:later|depois|out\\s+of\\s+(?:the|this)\\s+group|not\\s+in\\s+(?:the|this)\\s+group|don'?t\\s+let\\s+(?:him|her|them)\\s+see)`,
                'i',
              ).test(exclusionScan),
            );
            if (excluded) {
              matchedIds.delete(ch.id);
            }
          }

          const targetMemberIds = Array.from(matchedIds).sort();

          // Only reuse an existing group if it has the EXACT same member set
          // (so a secret group without someone doesn't accidentally reuse an older group that includes them)
          const existingGroup = stateRef.current.chats.find((c) => {
            if (c.type !== 'group') return false;
            return (
              c.memberIds.length === targetMemberIds.length &&
              [...c.memberIds].sort().every((id, idx) => id === targetMemberIds[idx])
            );
          });

          const now = Date.now();

          if (existingGroup) {
            // Reuse existing group instead of creating a duplicate!
            if (action.initialMessage) {
              const msg: ChatMessage = {
                id: createId('msg'),
                senderId: actor.id,
                senderName: actor.alias || actor.name,
                content: action.initialMessage,
                timestamp: now,
              };
              updateChatById(existingGroup.id, (c) => ({
                ...c,
                messages: [...c.messages, msg],
                lastActivityAt: now,
                unreadCount: activeChatIdRef.current === existingGroup.id ? 0 : c.unreadCount + 1,
              }));
              if (activeChatIdRef.current !== existingGroup.id) {
                const preview =
                  action.initialMessage.length > 50
                    ? `${action.initialMessage.slice(0, 50)}...`
                    : action.initialMessage;
                showToast(
                  `${actor.alias || actor.name} (${existingGroup.title}): ${preview}`,
                  existingGroup.id,
                );
              }
              if (
                existingGroup.memberIds.length > 1 &&
                cur.settings.behavior.autoReplyEnabled
              ) {
                const targetId = existingGroup.id;
                window.setTimeout(() => {
                  if (!abortControllersRef.current[targetId]) {
                    triggerReplyRef.current?.(targetId, 'normal');
                  }
                }, 1600);
              }
            }
          } else {
            const newGroupId = createId('group');
            const initialMessages: ChatMessage[] = action.initialMessage
              ? [
                  {
                    id: createId('msg'),
                    senderId: actor.id,
                    senderName: actor.alias || actor.name,
                    content: action.initialMessage,
                    timestamp: now,
                  },
                ]
              : [];

            const newGroup: ChatSession = {
              id: newGroupId,
              type: 'group',
              title: action.title,
              memberIds: targetMemberIds,
              chatScenario: `Group created by ${actor.name}.`,
              chatMemory: '',
              messages: initialMessages,
              unreadCount: initialMessages.length > 0 ? 1 : 0,
              lastActivityAt: now,
              createdAt: now,
              groupMaxTurns: cur.settings.behavior.defaultGroupMaxTurns,
            };

            updateState((prev) => ({
              ...prev,
              chats: [newGroup, ...prev.chats],
            }));

            showToast(
              `${actor.alias || actor.name} created group "${action.title}" — tap to open`,
              newGroupId,
            );

            if (
              initialMessages.length > 0 &&
              targetMemberIds.length > 1 &&
              cur.settings.behavior.autoReplyEnabled
            ) {
              window.setTimeout(() => {
                if (!abortControllersRef.current[newGroupId]) {
                  triggerReplyRef.current?.(newGroupId, 'normal');
                }
              }, 1800);
            }
          }
        } else if (action.type === 'send_group') {
          const q = action.groupTitle.trim().toLowerCase();
          const actorGroups = stateRef.current.chats.filter(
            (c) => c.type === 'group' && c.memberIds.includes(actor.id),
          );
          let targetGroup = actorGroups.find(
            (c) =>
              c.title.trim().toLowerCase() === q ||
              c.title.trim().toLowerCase().includes(q) ||
              q.includes(c.title.trim().toLowerCase()),
          );
          // Fallback: match by member names mentioned inside groupTitle, or sole group if actor is only in 1
          if (!targetGroup && actorGroups.length > 0) {
            targetGroup =
              actorGroups.find((g) =>
                g.memberIds.some((mid) => {
                  const ch = cur.characters.find((x) => x.id === mid);
                  return ch && ch.id !== actor.id && q.includes(ch.name.toLowerCase());
                }),
              ) || (actorGroups.length === 1 ? actorGroups[0] : undefined);
          }
          if (targetGroup) {
            const now = Date.now();
            const msg: ChatMessage = {
              id: createId('msg'),
              senderId: actor.id,
              senderName: actor.alias || actor.name,
              content: action.content,
              timestamp: now,
            };
            updateChatById(targetGroup.id, (c) => ({
              ...c,
              messages: [...c.messages, msg],
              lastActivityAt: now,
              unreadCount: activeChatIdRef.current === targetGroup.id ? 0 : c.unreadCount + 1,
            }));
            if (activeChatIdRef.current !== targetGroup.id) {
              const preview =
                action.content.length > 50 ? `${action.content.slice(0, 50)}...` : action.content;
              showToast(
                `${actor.alias || actor.name} (${targetGroup.title}): ${preview}`,
                targetGroup.id,
              );
            }
            if (targetGroup.memberIds.length > 1 && cur.settings.behavior.autoReplyEnabled) {
              const targetId = targetGroup.id;
              window.setTimeout(() => {
                if (!abortControllersRef.current[targetId]) {
                  triggerReplyRef.current?.(targetId, 'normal');
                }
              }, 1600);
            }
          } else {
            // Fallback: if the character tried to post in a deleted group whose name mentions another contact
            // (e.g. "Oli & Tokiko"), route it gracefully to a private char_dm with that contact instead of dropping it!
            const sessionChars = getSessionCharacters(cur);
            const fallbackChar = sessionChars.find(
              (c) =>
                c.id !== actor.id &&
                (q.includes(c.name.trim().toLowerCase()) ||
                  (c.alias && q.includes(c.alias.trim().toLowerCase()))),
            );
            if (fallbackChar) {
              const pairSorted = [actor.id, fallbackChar.id].sort();
              const existingCharDm = stateRef.current.chats.find(
                (c) =>
                  c.type === 'char_dm' &&
                  c.memberIds.length === 2 &&
                  [...c.memberIds].sort().every((id, idx) => id === pairSorted[idx]),
              );
              const now = Date.now();
              const dmMsg: ChatMessage = {
                id: createId('msg'),
                senderId: actor.id,
                senderName: actor.alias || actor.name,
                content: action.content,
                timestamp: now,
              };
              let targetChatId: string;
              if (existingCharDm) {
                targetChatId = existingCharDm.id;
                updateChatById(existingCharDm.id, (c) => ({
                  ...c,
                  messages: [...c.messages, dmMsg],
                  lastActivityAt: now,
                  unreadCount: activeChatIdRef.current === existingCharDm.id ? 0 : c.unreadCount + 1,
                }));
              } else {
                targetChatId = createId('cdm');
                const newCharDm: ChatSession = {
                  id: targetChatId,
                  type: 'char_dm',
                  title: `${actor.alias || actor.name} ↔ ${fallbackChar.alias || fallbackChar.name}`,
                  memberIds: [actor.id, fallbackChar.id],
                  chatScenario: `Private DM between ${actor.name} and ${fallbackChar.name}.`,
                  chatMemory: '',
                  messages: [dmMsg],
                  unreadCount: 1,
                  lastActivityAt: now,
                  createdAt: now,
                };
                updateState((prev) => ({
                  ...prev,
                  chats: [newCharDm, ...prev.chats],
                }));
              }
              if (activeChatIdRef.current !== targetChatId) {
                showToast(
                  `👁️ ${actor.alias || actor.name} DM'd ${fallbackChar.alias || fallbackChar.name}`,
                  targetChatId,
                );
              }
              if (cur.settings.behavior.autoReplyEnabled) {
                window.setTimeout(() => {
                  if (!abortControllersRef.current[targetChatId]) {
                    triggerReplyRef.current?.(targetChatId, 'normal');
                  }
                }, 1600);
              }
            }
          }
        } else if (action.type === 'add_member' && cur.settings.behavior.allowAiCreateGroup) {
          // Never immediately add someone in the same turn that just created a brand-new group
          if (actions.some((a) => a.type === 'create_group')) continue;
          const actorGroups = stateRef.current.chats.filter(
            (c) => c.type === 'group' && c.memberIds.includes(actor.id),
          );
          let targetGroup: ChatSession | undefined;
          if (action.groupTitle) {
            const q = action.groupTitle.trim().toLowerCase();
            targetGroup = actorGroups.find(
              (c) =>
                c.title.trim().toLowerCase() === q ||
                c.title.trim().toLowerCase().includes(q) ||
                q.includes(c.title.trim().toLowerCase()),
            );
          }
          if (!targetGroup) {
            const sourceChat = stateRef.current.chats.find((c) => c.id === sourceChatId);
            if (sourceChat?.type === 'group') {
              targetGroup = sourceChat;
            } else if (actorGroups.length === 1) {
              targetGroup = actorGroups[0];
            }
          }
          if (targetGroup) {
            const toAdd: CharacterCard[] = [];
            for (const rawName of action.memberNames) {
              const q = rawName.trim().toLowerCase();
              const found = cur.characters.find(
                (c) =>
                  c.name.toLowerCase() === q ||
                  (c.alias && c.alias.toLowerCase() === q) ||
                  c.name.toLowerCase().includes(q) ||
                  (c.alias && c.alias.toLowerCase().includes(q)),
              );
              if (
                found &&
                !targetGroup.memberIds.includes(found.id) &&
                !toAdd.some((x) => x.id === found.id)
              ) {
                toAdd.push(found);
              }
            }
            if (toAdd.length > 0) {
              const now = Date.now();
              const addedNames = toAdd.map((c) => c.alias || c.name).join(', ');
              const sysMsg: ChatMessage = {
                id: createId('msg'),
                senderId: 'system',
                senderName: 'System',
                content: `${actor.alias || actor.name} added ${addedNames} to the group`,
                timestamp: now,
              };
              const tgId = targetGroup.id;
              updateChatById(tgId, (c) => ({
                ...c,
                memberIds: [...c.memberIds, ...toAdd.map((x) => x.id)],
                messages: [...c.messages, sysMsg],
                lastActivityAt: now,
                unreadCount: activeChatIdRef.current === tgId ? 0 : c.unreadCount + 1,
              }));
              showToast(
                `${actor.alias || actor.name} added ${addedNames} to "${targetGroup.title}"`,
                tgId,
              );
              if (cur.settings.behavior.autoReplyEnabled) {
                window.setTimeout(() => {
                  if (!abortControllersRef.current[tgId]) {
                    triggerReplyRef.current?.(tgId, 'normal');
                  }
                }, 1800);
              }
            }
          }
        } else if (action.type === 'remove_member' && cur.settings.behavior.allowAiCreateGroup) {
          const actorGroups = stateRef.current.chats.filter(
            (c) => c.type === 'group' && c.memberIds.includes(actor.id),
          );
          let targetGroup: ChatSession | undefined;
          if (action.groupTitle) {
            const q = action.groupTitle.trim().toLowerCase();
            targetGroup = actorGroups.find(
              (c) =>
                c.title.trim().toLowerCase() === q ||
                c.title.trim().toLowerCase().includes(q) ||
                q.includes(c.title.trim().toLowerCase()),
            );
          }
          if (!targetGroup) {
            const sourceChat = stateRef.current.chats.find((c) => c.id === sourceChatId);
            if (sourceChat?.type === 'group') {
              targetGroup = sourceChat;
            } else if (actorGroups.length === 1) {
              targetGroup = actorGroups[0];
            }
          }
          if (targetGroup) {
            const toRemove: CharacterCard[] = [];
            for (const rawName of action.memberNames) {
              const q = rawName.trim().toLowerCase();
              const found = cur.characters.find(
                (c) =>
                  c.name.toLowerCase() === q ||
                  (c.alias && c.alias.toLowerCase() === q) ||
                  c.name.toLowerCase().includes(q) ||
                  (c.alias && c.alias.toLowerCase().includes(q)),
              );
              if (
                found &&
                targetGroup.memberIds.includes(found.id) &&
                !toRemove.some((x) => x.id === found.id)
              ) {
                toRemove.push(found);
              }
            }
            const remainingIds = targetGroup.memberIds.filter(
              (id) => !toRemove.some((r) => r.id === id),
            );
            if (toRemove.length > 0 && remainingIds.length >= 1) {
              const now = Date.now();
              const removedNames = toRemove.map((c) => c.alias || c.name).join(', ');
              const sysMsg: ChatMessage = {
                id: createId('msg'),
                senderId: 'system',
                senderName: 'System',
                content: `${actor.alias || actor.name} removed ${removedNames} from the group`,
                timestamp: now,
              };
              const tgId = targetGroup.id;
              updateChatById(tgId, (c) => ({
                ...c,
                memberIds: remainingIds,
                messages: [...c.messages, sysMsg],
                lastActivityAt: now,
              }));
              showToast(
                `${actor.alias || actor.name} removed ${removedNames} from "${targetGroup.title}"`,
                tgId,
              );
            }
          }
        } else if (action.type === 'dm_char' && cur.settings.behavior.allowAiCreateGroup) {
          const sessionChars = getSessionCharacters(cur);
          const q = action.targetName.trim().toLowerCase();
          const qFirst = q.split(/[\s(]+/)[0] || q;
          const targetChar = sessionChars.find((c) => {
            if (c.id === actor.id) return false;
            const n = c.name.trim().toLowerCase();
            const a = (c.alias || '').trim().toLowerCase();
            const nFirst = n.split(/\s+/)[0] || n;
            return (
              n === q ||
              (a.length > 0 && a === q) ||
              n.includes(q) ||
              q.includes(n) ||
              (a.length > 0 && (a.includes(q) || q.includes(a))) ||
              (qFirst.length >= 3 && (nFirst.startsWith(qFirst) || qFirst.startsWith(nFirst)))
            );
          });
          if (targetChar) {
            const pairSorted = [actor.id, targetChar.id].sort();
            const existingCharDm = stateRef.current.chats.find(
              (c) =>
                c.type === 'char_dm' &&
                c.memberIds.length === 2 &&
                [...c.memberIds].sort().every((id, idx) => id === pairSorted[idx]),
            );
            const now = Date.now();
            const dmMsg: ChatMessage = {
              id: createId('msg'),
              senderId: actor.id,
              senderName: actor.alias || actor.name,
              content: action.content,
              timestamp: now,
            };
            let targetChatId: string;
            if (existingCharDm) {
              targetChatId = existingCharDm.id;
              updateChatById(existingCharDm.id, (c) => ({
                ...c,
                messages: [...c.messages, dmMsg],
                lastActivityAt: now,
                unreadCount: activeChatIdRef.current === existingCharDm.id ? 0 : c.unreadCount + 1,
              }));
            } else {
              targetChatId = createId('cdm');
              const newCharDm: ChatSession = {
                id: targetChatId,
                type: 'char_dm',
                title: `${actor.alias || actor.name} ↔ ${targetChar.alias || targetChar.name}`,
                memberIds: [actor.id, targetChar.id],
                chatScenario: `Private DM between ${actor.name} and ${targetChar.name}.`,
                chatMemory: '',
                messages: [dmMsg],
                unreadCount: 1,
                lastActivityAt: now,
                createdAt: now,
              };
              updateState((prev) => ({
                ...prev,
                chats: [newCharDm, ...prev.chats],
              }));
            }

            if (activeChatIdRef.current !== targetChatId) {
              showToast(
                `👁️ ${actor.alias || actor.name} DM'd ${targetChar.alias || targetChar.name}`,
                targetChatId,
              );
            }
            if (cur.settings.behavior.autoReplyEnabled) {
              window.setTimeout(() => {
                if (!abortControllersRef.current[targetChatId]) {
                  triggerReplyRef.current?.(targetChatId, 'normal');
                }
              }, 1600);
            }
          }
        } else if (action.type === 'send_dm' && cur.settings.behavior.allowAiSideDm) {
          const now = Date.now();
          const dmMsg: ChatMessage = {
            id: createId('msg'),
            senderId: actor.id,
            senderName: actor.alias || actor.name,
            content: action.content,
            timestamp: now,
          };

          const existingDm = stateRef.current.chats.find(
            (c) => c.type === 'dm' && c.memberIds.length === 1 && c.memberIds[0] === actor.id,
          );

          let targetDmId: string;
          if (existingDm) {
            targetDmId = existingDm.id;
            updateChatById(existingDm.id, (c) => ({
              ...c,
              messages: [...c.messages, dmMsg],
              lastActivityAt: now,
              unreadCount: activeChatIdRef.current === existingDm.id ? 0 : c.unreadCount + 1,
            }));
          } else {
            targetDmId = createId('chat');
            const newDm: ChatSession = {
              id: targetDmId,
              type: 'dm',
              title: actor.alias || actor.name,
              memberIds: [actor.id],
              chatScenario: '',
              chatMemory: '',
              messages: [dmMsg],
              unreadCount: 1,
              lastActivityAt: now,
              createdAt: now,
            };
            updateState((prev) => ({
              ...prev,
              chats: [newDm, ...prev.chats],
            }));
          }

          if (activeChatIdRef.current !== targetDmId) {
            const preview =
              action.content.length > 55 ? `${action.content.slice(0, 55)}...` : action.content;
            notifyBackground(`${actor.alias || actor.name} (DM)`, preview, targetDmId);
          }
        } else if (action.type === 'visit_scene') {
          const q = action.location.trim().toLowerCase();
          const scenes = stateRef.current.chats.filter((c) => c.type === 'scene');
          let targetScene =
            scenes.find(
              (s) =>
                s.title.toLowerCase() === q ||
                s.title.toLowerCase().includes(q) ||
                q.includes(s.title.toLowerCase()),
            ) || scenes[0];

          const now = Date.now();
          const actorName = actor.alias || actor.name;
          const arriveMsg: ChatMessage = {
            id: createId('sys'),
            senderId: 'system',
            senderName: 'System',
            content: `${actorName} walked into ${targetScene ? targetScene.title : action.location}`,
            timestamp: now,
          };
          const entranceMsg: ChatMessage | null = action.content
            ? {
                id: createId('msg'),
                senderId: actor.id,
                senderName: actorName,
                content: action.content,
                timestamp: now + 50,
              }
            : null;

          let sceneId: string;
          let sceneTitle: string;
          let othersPresent = false;
          if (targetScene) {
            sceneId = targetScene.id;
            sceneTitle = targetScene.title;
            othersPresent = targetScene.memberIds.some((id) => id !== actor.id);
            updateChatById(targetScene.id, (c) => ({
              ...c,
              memberIds: c.memberIds.includes(actor.id) ? c.memberIds : [...c.memberIds, actor.id],
              messages: [...c.messages, arriveMsg, ...(entranceMsg ? [entranceMsg] : [])],
              lastActivityAt: now,
              unreadCount: activeSceneIdRef.current === targetScene.id ? 0 : c.unreadCount + 1,
            }));
          } else {
            const created = createDefaultOfficeScene();
            created.title = action.location || 'Office';
            created.memberIds = [actor.id];
            created.messages = [arriveMsg, ...(entranceMsg ? [entranceMsg] : [])];
            created.unreadCount = 1;
            sceneId = created.id;
            sceneTitle = created.title;
            updateState((prev) => ({ ...prev, chats: [...prev.chats, created] }));
          }

          showToast(`🚪 ${actorName} walked into ${sceneTitle} — tap to open`, sceneId);
          if (othersPresent && cur.settings.behavior.autoReplyEnabled) {
            window.setTimeout(() => {
              if (!abortControllersRef.current[sceneId]) {
                triggerReplyRef.current?.(sceneId, 'normal');
              }
            }, 1600);
          }
        } else if (action.type === 'leave_scene') {
          const srcScene = stateRef.current.chats.find(
            (c) => c.id === sourceChatId && c.type === 'scene',
          );
          if (srcScene && srcScene.memberIds.includes(actor.id)) {
            const now = Date.now();
            const actorName = actor.alias || actor.name;
            const leaveMsg: ChatMessage = {
              id: createId('sys'),
              senderId: 'system',
              senderName: 'System',
              content: `${actorName} left ${srcScene.title}`,
              timestamp: now,
            };
            updateChatById(srcScene.id, (c) => ({
              ...c,
              memberIds: c.memberIds.filter((id) => id !== actor.id),
              messages: [...c.messages, leaveMsg],
              lastActivityAt: now,
            }));
          }
        }
      }
    },
    [showToast, updateChatById, updateState],
  );

  // Core AI turn runner: generates and delivers multi-bubble replies with realistic typing indicators
  const runCharacterTurn = useCallback(
    async (params: {
      chatId: string;
      character: CharacterCard;
      mode:
        | 'normal'
        | 'first_mes_adapter'
        | 'idle_reaction'
        | 'emoji_reaction'
        | 'living_world'
        | 'continue';
      idleSeconds?: number;
      userIsTyping?: boolean;
      reactionContext?: { emoji: string; targetMessage: ChatMessage };
      unseenUserMessages?: ChatMessage[];
      allowGroupSkip?: boolean;
      signal: AbortSignal;
    }): Promise<ChatMessage | null> => {
      const {
        chatId,
        character,
        mode,
        idleSeconds,
        userIsTyping,
        reactionContext,
        unseenUserMessages,
        allowGroupSkip = false,
        signal,
      } = params;
      const cur = stateRef.current;
      const chat = cur.chats.find((c) => c.id === chatId);
      if (!chat) return null;

      const persona =
        cur.personas.find((p) => p.id === (chat.personaId || cur.settings.activePersonaId)) ||
        cur.personas[0];
      const basePreset =
        cur.settings.presets.find((p) => p.id === cur.settings.activePresetId) ||
        cur.settings.presets[0];
      // In-person scenes need more room for dialogue + *actions* than short phone SMS bubbles
      const preset =
        chat.type === 'scene'
          ? { ...basePreset, max_tokens: Math.max(480, Math.round(basePreset.max_tokens * 2)) }
          : basePreset;
      const allowedCharIds = new Set(getSessionCharacters(cur).map((c) => c.id));
      const members = chat.memberIds
        .filter((id) => allowedCharIds.has(id))
        .map((id) => cur.characters.find((c) => c.id === id))
        .filter((x): x is CharacterCard => Boolean(x));

      // Mark user's recent messages as read as soon as character starts typing
      const isSilentPreflight = mode === 'idle_reaction' || mode === 'living_world';
      if (!isSilentPreflight) {
        updateChatById(chatId, (c) => ({
          ...c,
          messages: c.messages.map((m) => (m.senderId === 'user' ? { ...m, read: true } : m)),
        }));
        setTypingCharByChat((prev) => ({ ...prev, [chatId]: character }));
      }

      // Record exact timestamp when this prompt snapshots the chat history
      lastPromptBuiltAtRef.current[chatId] = Date.now();

      const apiMessages = buildConversationMessages({
        chat: stateRef.current.chats.find((c) => c.id === chatId) || chat,
        character,
        persona,
        prompts: cur.settings.prompts,
        behavior: cur.settings.behavior,
        allMembers: members,
        allCharacters: getSessionCharacters(cur),
        allChats: stateRef.current.chats,
        moments: cur.moments,
        lorebook: cur.lorebook,
        stickers: cur.stickers,
        contextMessages: preset.contextMessages,
        mode,
        idleSeconds,
        userIsTyping,
        reactionContext,
        unseenUserMessages,
        allowGroupSkip,
        customModeEnabled: Boolean(cur.settings.customModeEnabled),
      });

      const useStreaming =
        cur.settings.behavior.streamingEnabled &&
        !isSilentPreflight &&
        (activeChatIdRef.current === chatId || activeSceneIdRef.current === chatId);

      let rawOutput: string;
      if (useStreaming) {
        rawOutput = await generateChatCompletionStream({
          baseUrl: cur.settings.koboldUrl,
          apiKey: cur.settings.apiKey,
          modelName: cur.settings.modelName,
          messages: apiMessages,
          preset,
          signal,
          onDelta: (accumulated) => {
            // Hide incomplete <think> blocks and partial [[ACTION:...]] tags while streaming
            const visibleRaw = accumulated
              .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
              .replace(
                /\[{1,2}\s*(?:SEND[\s_]+DM|PRIVATE[\s_]+DM|DM[\s_]+CHAR(?:ACTER)?|TEXT[\s_]+CHAR(?:ACTER)?|MESSAGE[\s_]+CHAR(?:ACTER)?|DM|SEND[S]?[\s_]+GROUP|CREATE[SD]?[\s_]+GROUP|NEW[\s_]+GROUP|ADD[S]?[\s_]+MEMBER[S]?|ADD[S]?[\s_]+TO[\s_]+GROUP|REMOVE[SD]?[\s_]+MEMBER[S]?|KICK[S]?[\s_]+MEMBER[S]?|KICK|VISIT(?:_SCENE)?|GO[\s_]+TO|ENTER(?:_ROOM)?|COME[\s_]+OVER|LEAVE(?:[\s_]+(?:SCENE|ROOM|OFFICE))?|REACT|VOICE|AUDIO|PHOTO|IMAGE|PIC|SELFIE|STATUS|MOOD|STICKER|SKIP(?:PING|PED)?)[\s\S]*$/i,
                '',
              )
              .trim();

            const liveBubbles = cleanAndSplitBubbles(
              visibleRaw,
              character.name,
              cur.settings.prompts.bubbleDelimiter,
              cur.settings.prompts.stripRoleplayAsterisks,
              chat.type === 'scene',
            );

            if (liveBubbles.length > 0) {
              setStreamingByChat((prev) => ({
                ...prev,
                [chatId]: { character, bubbles: liveBubbles },
              }));
              if (
                stateRef.current.settings.behavior.typingSoundEnabled &&
                activeChatIdRef.current === chatId
              ) {
                playTypingTick();
              }
            }
          },
        });
        setStreamingByChat((prev) => ({ ...prev, [chatId]: null }));
      } else {
        rawOutput = await generateChatCompletion({
          baseUrl: cur.settings.koboldUrl,
          apiKey: cur.settings.apiKey,
          modelName: cur.settings.modelName,
          messages: apiMessages,
          preset,
          signal,
        });
      }

      // Respect voluntary silence ([[SKIP]]) in idle, living_world, OR optional turns in groups / char_dm / multi-char scenes
      if (
        (isSilentPreflight ||
          ((chat.type === 'group' || chat.type === 'char_dm' || chat.type === 'scene') &&
            mode === 'normal' &&
            allowGroupSkip)) &&
        isIdleSkipResponse(rawOutput)
      ) {
        if (mode === 'idle_reaction') {
          idleNudgeCountRef.current[chatId] = 99;
        }
        setTypingCharByChat((prev) => ({ ...prev, [chatId]: null }));
        setStreamingByChat((prev) => ({ ...prev, [chatId]: null }));
        return null;
      }

      const { cleanedText, actions } = extractAiActions(rawOutput);

      let bubbles = cleanAndSplitBubbles(
        cleanedText,
        character.name,
        cur.settings.prompts.bubbleDelimiter,
        cur.settings.prompts.stripRoleplayAsterisks,
        chat.type === 'scene',
      );

      // Cap idle / sleep mode to configured max messages per autonomous window (boosted in Lively Mode)
      if (mode === 'idle_reaction') {
        const latestChat = stateRef.current.chats.find((c) => c.id === chatId);
        const winHrs = cur.settings.behavior.autonomousWindowHours ?? 2;
        const alreadySentIdle = latestChat
          ? countTrailingIdleMessages(latestChat.messages, winHrs)
          : 0;
        const baseCap = Math.max(1, cur.settings.behavior.idleMaxNudges || 2);
        const cap = cur.settings.livelyMode ? Math.max(5, baseCap * 2) : baseCap;
        const remaining = Math.max(0, cap - alreadySentIdle);
        bubbles = bubbles.slice(0, remaining);
      } else if (mode === 'living_world') {
        bubbles = bubbles.slice(0, cur.settings.livelyMode ? 3 : 2);
      }

      if (bubbles.length === 0) {
        setTypingCharByChat((prev) => ({ ...prev, [chatId]: null }));
        if (actions.length > 0) {
          executeAiActions(actions, character, chatId);
        }
        return null;
      }

      // Now that we know silent preflight will actually send a message, show typing indicator naturally
      if (isSilentPreflight) {
        setTypingCharByChat((prev) => ({ ...prev, [chatId]: character }));
      }

      const { realisticTypingDelay, bubbleDelayMinMs, bubbleDelayMaxMs } = cur.settings.behavior;
      let lastDelivered: ChatMessage | null = null;

      for (let i = 0; i < bubbles.length; i++) {
        const bubbleText = bubbles[i];
        if (!useStreaming) {
          if (i > 0) {
            setTypingCharByChat((prev) => ({ ...prev, [chatId]: character }));
            const delay = computeBubbleTypingDelay(
              bubbleText,
              bubbleDelayMinMs,
              bubbleDelayMaxMs,
              realisticTypingDelay,
            );
            await sleep(delay, signal);
          } else if (realisticTypingDelay) {
            // Small natural pause before first bubble lands
            await sleep(Math.min(550, Math.max(200, bubbleDelayMinMs * 0.45)), signal);
          }
        }

        const parsedBubble = cur.settings.behavior.richMediaEnabled
          ? parseNaturalMediaBubble(bubbleText)
          : { kind: 'text' as const, content: bubbleText };

        const msg: ChatMessage = {
          id: createId('msg'),
          senderId: character.id,
          senderName: character.alias || character.name,
          content: parsedBubble.content,
          ...(parsedBubble.kind !== 'text' ? { kind: parsedBubble.kind } : {}),
          ...(parsedBubble.durationSec ? { durationSec: parsedBubble.durationSec } : {}),
          timestamp: Date.now(),
          ...(mode === 'idle_reaction' || mode === 'living_world' ? { isIdleNudge: true } : {}),
        };

        lastDelivered = msg;

        const isViewingThis =
          (activeTabRef.current === 'chats' && activeChatIdRef.current === chatId) ||
          (activeTabRef.current === 'world' && activeSceneIdRef.current === chatId);

        updateChatById(chatId, (c) => ({
          ...c,
          messages: [...c.messages, msg],
          lastActivityAt: msg.timestamp,
          unreadCount: isViewingThis ? 0 : c.unreadCount + 1,
          ...(c.unmutedRecently ? { unmutedRecently: false } : {}),
        }));

        // Show phone-style push notification + chime if message arrives in a background chat
        if (!isViewingThis && i === 0) {
          const targetChat = stateRef.current.chats.find((c) => c.id === chatId);
          if (!targetChat?.muted && !stateRef.current.settings.doNotDisturb) {
            const preview = bubbleText.length > 60 ? `${bubbleText.slice(0, 60)}...` : bubbleText;
            const title = character.alias || character.name;
            showToast(`${title}: ${preview}`, chatId);
            if (stateRef.current.settings.behavior.notificationSoundEnabled) {
              playNotificationChime();
            }
            if (stateRef.current.settings.notificationsEnabled !== false) {
              sendBrowserNotification(title, preview, {
                chatId,
                tag: `pingchat-chat-${chatId}`,
                onClick: () => {
                  setActiveTab('chats');
                  setActiveChatId(chatId);
                  updateChatById(chatId, (c) => ({ ...c, unreadCount: 0 }));
                },
              });
            }
          }
        }
      }

      setTypingCharByChat((prev) => ({ ...prev, [chatId]: null }));
      const hadMoodOrStatus = actions.some((a) => a.type === 'mood' || a.type === 'status');
      const hadCrossChatAction = actions.some(
        (a) =>
          a.type === 'send_dm' ||
          a.type === 'dm_char' ||
          a.type === 'send_group' ||
          a.type === 'create_group' ||
          a.type === 'add_member' ||
          a.type === 'remove_member' ||
          a.type === 'visit_scene' ||
          a.type === 'leave_scene',
      );
      if (actions.length > 0) {
        executeAiActions(actions, character, chatId);
      }
      if (!hadCrossChatAction && mode === 'normal') {
        // Unified Post-Turn Action Router (temp 0.15): cleanly routes any cross-chat/world intent
        // (DM_CHAR, SEND_DM, SEND_GROUP, CREATE_GROUP, ADD/REMOVE_MEMBER, VISIT) without competing regexes.
        const latestChat = stateRef.current.chats.find((c) => c.id === chatId);
        if (latestChat) {
          const actorGroups = stateRef.current.chats.filter(
            (c) => c.type === 'group' && c.memberIds.includes(character.id),
          );
          const lastUserMsg = [...latestChat.messages]
            .reverse()
            .find((m) => m.senderId === 'user');
          const otherCharNames = getSessionCharacters(cur)
            .filter((c) => c.id !== character.id)
            .flatMap((c) => [c.name, ...(c.alias ? [c.alias] : [])]);
          const sceneNames = stateRef.current.chats
            .filter((c) => c.type === 'scene')
            .map((c) => c.title);

          if (
            shouldRunActionRouter({
              chatType: latestChat.type,
              userText: lastUserMsg?.content || '',
              aiText: cleanedText,
              otherCharacterNames: otherCharNames,
              sceneNames,
              allowAiSideDm: cur.settings.behavior.allowAiSideDm,
              allowAiCreateGroup: cur.settings.behavior.allowAiCreateGroup,
            })
          ) {
            try {
              const existingGroupsText = actorGroups
                .map((g) => {
                  const mNames = g.memberIds
                    .map((id) => cur.characters.find((ch) => ch.id === id)?.name)
                    .filter(Boolean)
                    .join(', ');
                  return `"${g.title}" (${mNames})`;
                })
                .join('; ');
              const availableContactsText = getSessionCharacters(cur)
                .filter((c) => c.id !== character.id)
                .map((c) => c.name)
                .join(', ');
              const alreadyInSceneTitle = stateRef.current.chats.find(
                (c) => c.type === 'scene' && c.memberIds.includes(character.id),
              )?.title;

              const actionPrompt = buildUnifiedActionRouterMessages({
                chatType: latestChat.type,
                currentTitle: latestChat.title,
                character,
                persona,
                recentMessages: latestChat.messages,
                existingGroupsText,
                availableContactsText,
                availableScenesText: sceneNames.join(', ') || 'Office',
                alreadyInSceneTitle,
                allowAiSideDm: cur.settings.behavior.allowAiSideDm,
                allowAiCreateGroup: cur.settings.behavior.allowAiCreateGroup,
              });

              const actionRaw = await generateChatCompletion({
                baseUrl: cur.settings.koboldUrl,
                apiKey: cur.settings.apiKey,
                modelName: cur.settings.modelName,
                messages: actionPrompt,
                preset: {
                  ...preset,
                  temperature: 0.15,
                  max_tokens: 150,
                  stopSequences: [],
                },
                signal,
              });

              const { actions: dispatched } = extractAiActions(actionRaw);
              if (dispatched.length > 0) {
                executeAiActions(dispatched, character, chatId);
              }
            } catch {
              // Ignore router errors or aborts silently
            }
          }
        }
      }

      // Dedicated lightweight mood & live status updater (runs every 3 turns or when empty)
      if (cur.settings.behavior.dynamicStatusEnabled && !hadMoodOrStatus && mode === 'normal') {
        const count = (moodRefreshCounterRef.current[character.id] || 0) + 1;
        moodRefreshCounterRef.current[character.id] = count;
        const needsInit = !character.mood?.trim() || !character.statusText?.trim();
        if (needsInit || count % 3 === 0) {
          const latestChat = stateRef.current.chats.find((c) => c.id === chatId);
          if (latestChat && latestChat.messages.length >= 2) {
            generateChatCompletion({
              baseUrl: cur.settings.koboldUrl,
              apiKey: cur.settings.apiKey,
              modelName: cur.settings.modelName,
              messages: buildMoodStatusMessages({
                character,
                persona,
                recentMessages: latestChat.messages,
              }),
              preset: {
                ...preset,
                temperature: 0.25,
                max_tokens: 45,
                stopSequences: [],
              },
              signal,
            })
              .then((rawState) => {
                const { actions: stateActions } = extractAiActions(rawState);
                const onlyMoodStatus = stateActions.filter(
                  (a) => a.type === 'mood' || a.type === 'status' || a.type === 'relationship',
                );
                if (onlyMoodStatus.length > 0) {
                  executeAiActions(onlyMoodStatus, character, chatId);
                }
              })
              .catch(() => {});
          }
        }
      }

      return lastDelivered;
    },
    [executeAiActions, showToast, updateChatById],
  );

  // Rolling internal memory summarizer (consolidates older messages into chatMemory)
  const summarizeChatMemory = useCallback(
    async (chatId: string, force = false) => {
      if (summarizingRef.current[chatId]) return;
      if (!force && Object.keys(abortControllersRef.current).length > 0) return;

      const cur = stateRef.current;
      const chat = cur.chats.find((c) => c.id === chatId);
      if (!chat || chat.messages.length === 0) return;

      const nonSystem = chat.messages.filter((m) => m.senderId !== 'system');
      const lastIdx = chat.lastSummarizedMessageId
        ? nonSystem.findIndex((m) => m.id === chat.lastSummarizedMessageId)
        : -1;
      const unsummarized = lastIdx >= 0 ? nonSystem.slice(lastIdx + 1) : nonSystem;

      let toSummarize: ChatMessage[];
      if (force) {
        toSummarize = unsummarized.length > 0 ? unsummarized : nonSystem.slice(-60);
      } else {
        const threshold = Math.max(10, cur.settings.behavior.autoSummarizeEvery || 24);
        const keepRecent = 8;
        if (unsummarized.length < threshold) return;
        toSummarize = unsummarized.slice(0, Math.max(1, unsummarized.length - keepRecent));
      }

      if (toSummarize.length === 0) return;

      const allowedCharIds = new Set(getSessionCharacters(cur).map((c) => c.id));
      const members = chat.memberIds
        .filter((id) => allowedCharIds.has(id))
        .map((id) => cur.characters.find((c) => c.id === id))
        .filter((x): x is CharacterCard => Boolean(x));
      const persona =
        cur.personas.find((p) => p.id === (chat.personaId || cur.settings.activePersonaId)) ||
        cur.personas[0];
      const basePreset =
        cur.settings.presets.find((p) => p.id === cur.settings.activePresetId) ||
        cur.settings.presets[0];

      const summaryPreset = {
        ...basePreset,
        temperature: Math.min(0.4, basePreset.temperature),
        max_tokens: 420,
        stopSequences: [],
      };

      summarizingRef.current[chatId] = true;
      setSummarizingChats((prev) => ({ ...prev, [chatId]: true }));

      try {
        const apiMessages = buildMemorySummaryMessages({
          chat,
          members,
          persona,
          prompts: cur.settings.prompts,
          messagesToSummarize: toSummarize,
        });

        const raw = await generateChatCompletion({
          baseUrl: cur.settings.koboldUrl,
          apiKey: cur.settings.apiKey,
          modelName: cur.settings.modelName,
          messages: apiMessages,
          preset: summaryPreset,
        });

        const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        if (cleaned) {
          const lastCovered = toSummarize[toSummarize.length - 1];
          updateChatById(chatId, (c) => ({
            ...c,
            chatMemory: cleaned,
            lastSummarizedMessageId: lastCovered.id,
            lastSummarizedAt: Date.now(),
          }));
          if (force) {
            showToast('Chat memory updated.');
          }
        }
      } catch (err) {
        if (force) {
          showToast((err as Error)?.message || 'Failed to summarize memory');
        }
      } finally {
        delete summarizingRef.current[chatId];
        setSummarizingChats((prev) => ({ ...prev, [chatId]: false }));
      }
    },
    [showToast, updateChatById],
  );

  // Trigger AI response for DM or Live Group
  const triggerReply = useCallback(
    async (
      chatId: string,
      mode:
        | 'normal'
        | 'first_mes_adapter'
        | 'idle_reaction'
        | 'emoji_reaction'
        | 'living_world'
        | 'continue' = 'normal',
      options?: {
        idleSeconds?: number;
        userIsTyping?: boolean;
        specificCharacterId?: string;
        reactionContext?: { emoji: string; targetMessage: ChatMessage };
        unseenUserMessages?: ChatMessage[];
      },
    ) => {
      // Cancel any pending auto-reply timer
      if (autoReplyTimersRef.current[chatId]) {
        window.clearTimeout(autoReplyTimersRef.current[chatId]);
        delete autoReplyTimersRef.current[chatId];
      }

      // If a generation is already running for this chat, keep pending user messages
      // queued so the finally block triggers a follow-up right after the current turn finishes.
      if (abortControllersRef.current[chatId]) {
        return;
      }

      const cur = stateRef.current;
      const chat = cur.chats.find((c) => c.id === chatId);
      if (!chat) return;

      const allowedCharIds = new Set(getSessionCharacters(cur).map((c) => c.id));
      const members = chat.memberIds
        .filter((id) => allowedCharIds.has(id))
        .map((id) => cur.characters.find((c) => c.id === id))
        .filter((x): x is CharacterCard => Boolean(x));

      if (members.length === 0) {
        showToast('No character members in this chat.');
        return;
      }

      const isBackgroundGen =
        mode === 'living_world' ||
        mode === 'idle_reaction' ||
        (chat.type === 'char_dm' && activeChatIdRef.current !== chatId);

      // GPU Priority Yield: user-facing turns immediately preempt background Living World / Idle / Spy DM jobs
      if (!isBackgroundGen) {
        abortBackgroundGenerations(chatId);
      }

      const ctrl = new AbortController();
      abortControllersRef.current[chatId] = ctrl;
      if (isBackgroundGen) {
        backgroundGenChatIdsRef.current.add(chatId);
      }
      setGeneratingChats((prev) => ({ ...prev, [chatId]: true }));

      try {
        if (chat.type === 'dm' || mode === 'first_mes_adapter' || options?.specificCharacterId) {
          const targetChar =
            members.find((m) => m.id === options?.specificCharacterId) || members[0];
          await runCharacterTurn({
            chatId,
            character: targetChar,
            mode,
            idleSeconds: options?.idleSeconds,
            userIsTyping: options?.userIsTyping,
            reactionContext: options?.reactionContext,
            unseenUserMessages: options?.unseenUserMessages,
            signal: ctrl.signal,
          });
        } else if (chat.type === 'char_dm' && members.length >= 2) {
          // Balanced character-to-character private DM: organic decaying turns so it feels natural
          // without hogging the GPU or blocking Living World, Groups, Office, or user chats
          const maxBurst = cur.settings.livelyMode ? 5 : 4;
          let lastSenderId = chat.messages[chat.messages.length - 1]?.senderId;

          for (let turn = 0; turn < maxBurst; turn++) {
            // Yield immediately if the user is actively interacting in another chat/scene
            const otherActiveGen = Object.keys(abortControllersRef.current).some(
              (id) => id !== chatId,
            );
            if (turn > 0 && otherActiveGen) break;

            const nextSpeaker =
              members.find((m) => m.id !== lastSenderId) || members[turn % members.length];
            if (turn > 0) {
              await sleep(1100 + Math.random() * 1400, ctrl.signal);
            }
            const delivered = await runCharacterTurn({
              chatId,
              character: nextSpeaker,
              mode: 'normal',
              allowGroupSkip: turn >= 1,
              signal: ctrl.signal,
            });
            if (!delivered) break;
            lastSenderId = nextSpeaker.id;

            // Decaying continuation probability after initial reply
            if (turn >= 1) {
              const { hot } = isGroupTopicHot(delivered, members);
              const keepGoingChance = hot
                ? Math.max(0.15, 0.72 - turn * 0.22)
                : Math.max(0, 0.25 - turn * 0.15);
              if (Math.random() >= keepGoingChance) {
                break;
              }
            }
          }
        } else {
          // Live group burst (boosted turns when Lively Mode is active)
          const baseTurns = chat.groupMaxTurns ?? cur.settings.behavior.defaultGroupMaxTurns;
          const maxTurns = cur.settings.livelyMode ? Math.min(6, baseTurns + 2) : baseTurns;
          const lastMsg =
            options?.unseenUserMessages?.[options.unseenUserMessages.length - 1] ||
            chat.messages[chat.messages.length - 1];
          const speakerQueue = pickGroupSpeakerQueue({
            chat,
            members,
            maxTurns:
              mode === 'idle_reaction' || mode === 'emoji_reaction'
                ? 1
                : mode === 'living_world'
                  ? cur.settings.livelyMode
                    ? Math.min(4, maxTurns)
                    : Math.min(2, members.length)
                  : maxTurns,
            lastMessage: lastMsg,
            lively: Boolean(cur.settings.livelyMode),
          });

          const spokenIds = new Set<string>();
          let deliveredCount = 0;
          const hardExtensionCap = cur.settings.livelyMode
            ? Math.min(8, maxTurns + 3)
            : Math.min(6, maxTurns + 2);

          for (let i = 0; i < speakerQueue.length; i++) {
            const speaker = speakerQueue[i];
            if (i > 0) {
              await sleep(900 + Math.random() * 1100, ctrl.signal);
            }
            const delivered = await runCharacterTurn({
              chatId,
              character: speaker,
              mode: i === 0 ? mode : 'normal',
              idleSeconds: options?.idleSeconds,
              userIsTyping: i === 0 ? options?.userIsTyping : undefined,
              reactionContext: i === 0 ? options?.reactionContext : undefined,
              unseenUserMessages: i === 0 ? options?.unseenUserMessages : undefined,
              allowGroupSkip: i > 0 && deliveredCount > 0,
              signal: ctrl.signal,
            });
            spokenIds.add(speaker.id);

            if (!delivered) continue;
            deliveredCount++;

            // If this speaker @mentioned another member who hasn't spoken yet, let them jump in next
            if (i + 1 < speakerQueue.length) {
              const mentionedNext = members.find(
                (m) =>
                  m.id !== speaker.id &&
                  !spokenIds.has(m.id) &&
                  delivered.content.toLowerCase().includes(`@${m.name.toLowerCase()}`),
              );
              if (mentionedNext && !speakerQueue.slice(i + 1).some((s) => s.id === mentionedNext.id)) {
                speakerQueue.splice(i + 1, 0, mentionedNext);
              }
            } else if (
              mode !== 'idle_reaction' &&
              mode !== 'emoji_reaction' &&
              members.length > 1 &&
              speakerQueue.length < hardExtensionCap
            ) {
              // At the end of the planned queue: if the topic is still actively hot
              // (open question, direct @mention/name, or heated exchange), extend organically
              // until the topic naturally winds down (up to hardExtensionCap)!
              const { hot, targetMember } = isGroupTopicHot(delivered, members);
              const extendChance = cur.settings.livelyMode ? 0.85 : 0.65;
              if (hot && Math.random() < extendChance) {
                const others = members.filter((m) => m.id !== speaker.id);
                const nextSpeaker =
                  targetMember || others[Math.floor(Math.random() * others.length)];
                if (nextSpeaker) {
                  speakerQueue.push(nextSpeaker);
                }
              }
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          showToast((err as Error)?.message || 'Failed to reach KoboldCpp');
        }
      } finally {
        delete abortControllersRef.current[chatId];
        backgroundGenChatIdsRef.current.delete(chatId);
        setTypingCharByChat((prev) => ({ ...prev, [chatId]: null }));
        setStreamingByChat((prev) => ({ ...prev, [chatId]: null }));
        setGeneratingChats((prev) => ({ ...prev, [chatId]: false }));

        // Check if the user sent any messages AFTER the last prompt snapshot was built
        const lastSnapshotAt = lastPromptBuiltAtRef.current[chatId] || 0;
        const queued = pendingUserMsgsRef.current[chatId] || [];
        const unseen = queued.filter((m) => m.timestamp > lastSnapshotAt);
        delete pendingUserMsgsRef.current[chatId];

        if (unseen.length > 0 && stateRef.current.settings.behavior.autoReplyEnabled) {
          if (userTypingChatIdRef.current === chatId) {
            // User is actively typing another follow-up bubble — wait for them to finish
            pendingUserMsgsRef.current[chatId] = unseen;
            window.setTimeout(() => {
              if (userTypingChatIdRef.current !== chatId && !abortControllersRef.current[chatId]) {
                const carry = pendingUserMsgsRef.current[chatId] || unseen;
                delete pendingUserMsgsRef.current[chatId];
                triggerReply(chatId, 'normal', { unseenUserMessages: carry });
              }
            }, 1400);
          } else {
            window.setTimeout(() => {
              triggerReply(chatId, 'normal', { unseenUserMessages: unseen });
            }, 750);
          }
        } else {
          // Trigger silent rolling memory summary in background if threshold reached
          if (stateRef.current.settings.behavior.autoSummarizeEnabled) {
            window.setTimeout(() => {
              summarizeChatMemory(chatId, false);
            }, 1200);
          }
        }
      }
    },
    [abortBackgroundGenerations, runCharacterTurn, showToast, summarizeChatMemory],
  );
  triggerReplyRef.current = triggerReply;

  // Mini-sleeper: waits a few seconds after user sends a message so they can chain multiple bubbles,
  // and holds off generating while the user is actively typing text (not merely focused on the box).
  const scheduleAutoReply = useCallback(
    (chatId: string, delayOverrideMs?: number) => {
      const behavior = stateRef.current.settings.behavior;
      if (!behavior.autoReplyEnabled) return;

      if (autoReplyTimersRef.current[chatId]) {
        window.clearTimeout(autoReplyTimersRef.current[chatId]);
      }

      const waitMs =
        delayOverrideMs !== undefined
          ? delayOverrideMs
          : Math.max(1200, behavior.autoReplyDelayMs);

      autoReplyTimersRef.current[chatId] = window.setTimeout(() => {
        delete autoReplyTimersRef.current[chatId];
        // Hold off while the user is actively typing another message in this chat
        if (userTypingChatIdRef.current === chatId) {
          scheduleAutoReply(chatId, 900);
          return;
        }
        triggerReply(chatId, 'normal');
      }, waitMs);
    },
    [triggerReply],
  );

  // Idle / silence reaction watcher across active AND background chats
  useEffect(() => {
    if (!hydrated || !state.settings.behavior.idleReactionEnabled) return;

    const interval = window.setInterval(() => {
      const cur = stateRef.current;
      const behavior = cur.settings.behavior;
      if (!behavior.idleReactionEnabled) return;

      // Avoid competing with any active LLM generation on local GPU
      if (Object.keys(abortControllersRef.current).length > 0) return;

      // Global cross-chat cooldown (2.5 min) so multiple chats never nag at the same time
      if (Date.now() - lastGlobalIdleAtRef.current < 150_000) return;

      const activeId = activeChatIdRef.current;
      const now = Date.now();
      const maxRecentAgeSec = 6 * 3600; // Only recent chats (within 6h) send background follow-ups

      const candidates: { chat: ChatSession; elapsedSec: number }[] = [];

      const visibleChats = getSessionVisibleChats(cur);
      for (const chat of visibleChats) {
        if (chat.type === 'char_dm') continue;
        const isCurrent = chat.id === activeId;
        if (chat.muted) continue;
        if (!isCurrent && (cur.settings.doNotDisturb || !behavior.idleBackgroundChats)) continue;
        if (autoReplyTimersRef.current[chat.id] || emojiTimersRef.current[chat.id]) continue;
        if (isCurrent && !behavior.allowInterruptWhileTyping && userTypingChatIdRef.current === chat.id) {
          continue;
        }
        if (chat.messages.length === 0 || chat.memberIds.length === 0) continue;

        const lastMsg = chat.messages[chat.messages.length - 1];
        if (lastMsg.senderId === 'user') continue;
        if (idleCheckedMsgIdRef.current[chat.id] === lastMsg.id) continue;

        const baseCap = Math.max(1, behavior.idleMaxNudges || 2);
        const maxIdleCap = cur.settings.livelyMode ? Math.max(5, baseCap * 2) : baseCap;
        const winHrs = behavior.autonomousWindowHours ?? 2;
        const trailingIdleCount = countTrailingIdleMessages(chat.messages, winHrs);
        if (trailingIdleCount >= maxIdleCap || idleNudgeCountRef.current[chat.id] === 99) continue;

        const elapsedSec = (now - lastMsg.timestamp) / 1000;
        const effectiveThresholdSec = computeEffectiveIdleSeconds(
          chat.messages,
          behavior.idleReactionSeconds,
          trailingIdleCount,
        );
        if (elapsedSec >= effectiveThresholdSec && elapsedSec <= maxRecentAgeSec) {
          // Mark this last message as evaluated so we don't re-roll every 1.5s
          idleCheckedMsgIdRef.current[chat.id] = lastMsg.id;
          if (!shouldConsiderIdleForMessage(lastMsg)) continue;
          candidates.push({ chat, elapsedSec });
        }
      }

      if (candidates.length === 0) return;

      // Prioritize active chat if ready, otherwise pick the most recently active background chat
      candidates.sort((a, b) => {
        if (a.chat.id === activeId) return -1;
        if (b.chat.id === activeId) return 1;
        return a.elapsedSec - b.elapsedSec;
      });

      const chosen = candidates[0];
      const isUserTypingHere = chosen.chat.id === activeId && userTypingChatIdRef.current === chosen.chat.id;
      lastGlobalIdleAtRef.current = Date.now();
      idleNudgeCountRef.current[chosen.chat.id] =
        (idleNudgeCountRef.current[chosen.chat.id] || 0) + 1;
      triggerReply(chosen.chat.id, 'idle_reaction', {
        idleSeconds: chosen.elapsedSec,
        userIsTyping: isUserTypingHere,
      });
    }, 1500);

    return () => window.clearInterval(interval);
  }, [hydrated, state.settings.behavior.idleReactionEnabled, triggerReply]);

  // Trigger a spontaneous Living World event (DM check-in or autonomous group chatter)
  const triggerLivingWorldEvent = useCallback(
    (force = false) => {
      const cur = stateRef.current;
      const behavior = cur.settings.behavior;
      const isLively = Boolean(cur.settings.livelyMode);
      if (!force && ((!behavior.livingWorldEnabled && !isLively) || cur.settings.doNotDisturb)) {
        return;
      }
      if (Object.keys(abortControllersRef.current).length > 0) return;

      const activeId = activeChatIdRef.current;
      const now = Date.now();
      const minQuietMs = force ? 0 : isLively ? 12_000 : 60_000;

      const eligible: ChatSession[] = getSessionVisibleChats(cur).filter((c) => {
        if (c.memberIds.length === 0 || c.muted) return false;
        if (c.type === 'group' && !behavior.livingWorldAllowGroupChatter && !isLively) return false;
        if (c.type === 'dm' && !behavior.livingWorldAllowSpontaneousDm && !isLively) return false;
        if (c.id === activeId && userTypingChatIdRef.current === c.id) return false;
        if (now - c.lastActivityAt < minQuietMs) return false;
        // Allow at most idleMaxNudges autonomous messages per configured window (boosted in Lively Mode)
        const winHrs = behavior.autonomousWindowHours ?? 2;
        const baseCap = Math.max(1, behavior.idleMaxNudges || 2);
        const cap = isLively ? Math.max(6, baseCap * 2) : baseCap;
        if (!force && countTrailingIdleMessages(c.messages, winHrs) >= cap) return false;
        return true;
      });

      if (eligible.length === 0) {
        if (force) showToast('No eligible chats for a Living World event yet.');
        return;
      }

      // In Lively Mode, if the user is watching an open group chat, prioritize keeping THAT group alive (65%)!
      const activeGroup = eligible.find((c) => c.id === activeId && c.type === 'group');
      let chosen: ChatSession;
      if (isLively && activeGroup && Math.random() < 0.65) {
        chosen = activeGroup;
      } else {
        const bg = eligible.filter((c) => c.id !== activeId);
        const pool = bg.length > 0 && Math.random() < 0.72 ? bg : eligible;
        chosen = pool[Math.floor(Math.random() * pool.length)];
      }

      triggerReply(chosen.id, 'living_world');
    },
    [showToast, triggerReply],
  );

  // Autonomous Living World heartbeat scheduler (runs faster when Lively Mode is ON)
  useEffect(() => {
    if (!hydrated || (!state.settings.behavior.livingWorldEnabled && !state.settings.livelyMode)) {
      return;
    }

    let timerId: number | null = null;
    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled) return;
      const isLively = Boolean(stateRef.current.settings.livelyMode);
      const mins = Math.max(1, stateRef.current.settings.behavior.livingWorldIntervalMinutes || 4);
      const baseMs = isLively ? Math.max(35_000, Math.round((mins * 60_000) / 3)) : mins * 60_000;
      // Organic random jitter between 75% and 125% of configured interval
      const delayMs = Math.round(baseMs * (0.75 + Math.random() * 0.5));
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        triggerLivingWorldEvent(false);
        scheduleNext();
      }, delayMs);
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    hydrated,
    state.settings.behavior.livingWorldEnabled,
    state.settings.behavior.livingWorldIntervalMinutes,
    state.settings.livelyMode,
    triggerLivingWorldEvent,
  ]);

  // Send user message (always non-blocking so user can send multiple texts or interrupt naturally)
  const handleSendMessage = useCallback(
    (
      chatId: string,
      text: string,
      replyToId?: string,
      media?: { kind: 'voice' | 'photo' | 'sticker'; durationSec?: number; photoDataUrl?: string },
    ) => {
      unlockAudio();
      abortBackgroundGenerations(chatId);
      const cur = stateRef.current;
      const chat = cur.chats.find((c) => c.id === chatId);
      if (!chat) return;
      const persona =
        cur.personas.find((p) => p.id === (chat.personaId || cur.settings.activePersonaId)) ||
        cur.personas[0];

      const activePrivateQuote =
        pendingPrivateReply && pendingPrivateReply.targetChatId === chatId
          ? pendingPrivateReply.quote
          : undefined;

      const msg: ChatMessage = {
        id: createId('msg'),
        senderId: 'user',
        senderName: persona?.name || 'You',
        content: text,
        timestamp: Date.now(),
        replyToId,
        ...(activePrivateQuote ? { crossChatQuote: activePrivateQuote } : {}),
        read: false,
        ...(media
          ? {
              kind: media.kind,
              durationSec: media.durationSec,
              photoDataUrl: media.photoDataUrl,
            }
          : {}),
      };
      if (activePrivateQuote) {
        setPendingPrivateReply(null);
      }

      idleNudgeCountRef.current[chatId] = 0;
      pendingUserMsgsRef.current[chatId] = [
        ...(pendingUserMsgsRef.current[chatId] || []),
        msg,
      ];

      updateChatById(chatId, (c) => ({
        ...c,
        messages: [...c.messages, msg],
        lastActivityAt: msg.timestamp,
      }));

      scheduleAutoReply(chatId);
    },
    [pendingPrivateReply, scheduleAutoReply, updateChatById],
  );

  // Import SillyTavern cards (.png / .json)
  const handleImportCards = useCallback(
    async (files: FileList) => {
      const imported: CharacterCard[] = [];
      let failed = 0;

      for (const file of Array.from(files)) {
        try {
          const card = await parseCharacterCardFile(file);
          imported.push(card);
        } catch (err) {
          failed++;
          console.error(err);
        }
      }

      if (imported.length > 0) {
        const importedIds = imported.map((c) => c.id);
        updateState((prev) => {
          const activeSessId = prev.activeSessionId || prev.sessions?.[0]?.id;
          return {
            ...prev,
            characters: [...imported, ...prev.characters],
            sessions: prev.sessions?.map((s) =>
              s.id === activeSessId
                ? {
                    ...s,
                    characterIds: Array.from(new Set([...s.characterIds, ...importedIds])),
                  }
                : s,
            ),
          };
        });
        showToast(
          imported.length === 1
            ? `Imported "${imported[0].name}"`
            : `Imported ${imported.length} contacts`,
        );
      }
      if (failed > 0) {
        showToast(`Could not parse ${failed} file(s). Make sure they are V2/V3 .png or .json cards.`);
      }
    },
    [showToast, updateState],
  );

  // Open or create a 1-on-1 DM with a character (starts clean, ignoring first_mes!)
  const handleStartDm = useCallback(
    (characterId: string): string | null => {
      const existing = stateRef.current.chats.find(
        (c) => c.type === 'dm' && c.memberIds.length === 1 && c.memberIds[0] === characterId,
      );
      if (existing) {
        setActiveTab('chats');
        setActiveChatId(existing.id);
        updateChatById(existing.id, (c) => ({ ...c, unreadCount: 0 }));
        return existing.id;
      }

      const char = stateRef.current.characters.find((c) => c.id === characterId);
      if (!char) return null;

      const now = Date.now();
      const newChat: ChatSession = {
        id: createId('chat'),
        type: 'dm',
        title: char.alias || char.name,
        memberIds: [char.id],
        chatScenario: '',
        chatMemory: '',
        messages: [],
        unreadCount: 0,
        lastActivityAt: now,
        createdAt: now,
      };

      updateState((prev) => ({
        ...prev,
        chats: [newChat, ...prev.chats],
      }));
      setActiveTab('chats');
      setActiveChatId(newChat.id);
      return newChat.id;
    },
    [updateChatById, updateState],
  );

  const handleCreateGroup = useCallback(
    (title: string, memberIds: string[], chatScenario: string) => {
      const now = Date.now();
      const newChat: ChatSession = {
        id: createId('group'),
        type: 'group',
        title,
        memberIds,
        chatScenario,
        chatMemory: '',
        messages: [],
        unreadCount: 0,
        lastActivityAt: now,
        createdAt: now,
        groupMaxTurns: stateRef.current.settings.behavior.defaultGroupMaxTurns,
      };
      updateState((prev) => ({
        ...prev,
        chats: [newChat, ...prev.chats],
      }));
      setActiveTab('chats');
      setActiveChatId(newChat.id);
    },
    [updateState],
  );

  const handleRegenerateMessage = useCallback(
    (chatId: string, messageId: string) => {
      const chat = stateRef.current.chats.find((c) => c.id === chatId);
      if (!chat) return;
      const idx = chat.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;
      const targetMsg = chat.messages[idx];
      if (targetMsg.senderId === 'user') return;

      // Remove this message and any immediately following bubbles from the same sender
      let endIdx = idx + 1;
      while (
        endIdx < chat.messages.length &&
        chat.messages[endIdx].senderId === targetMsg.senderId
      ) {
        endIdx++;
      }

      const nextMessages = [
        ...chat.messages.slice(0, idx),
        ...chat.messages.slice(endIdx),
      ];

      updateChatById(chatId, (c) => ({ ...c, messages: nextMessages }));

      window.setTimeout(() => {
        triggerReply(chatId, 'normal', { specificCharacterId: targetMsg.senderId });
      }, 80);
    },
    [triggerReply, updateChatById],
  );

  const handleUserTypingChange = useCallback((typing: boolean) => {
    userTypingChatIdRef.current = typing ? activeChatIdRef.current : null;
  }, []);

  const stopAllActiveActivity = useCallback(() => {
    Object.values(abortControllersRef.current).forEach((ctrl) => ctrl.abort());
    abortControllersRef.current = {};
    Object.values(autoReplyTimersRef.current).forEach((id) => window.clearTimeout(id));
    autoReplyTimersRef.current = {};
    Object.values(emojiTimersRef.current).forEach((id) => window.clearTimeout(id));
    emojiTimersRef.current = {};
    summarizingRef.current = {};
    moodRefreshCounterRef.current = {};
    idleNudgeCountRef.current = {};
    idleCheckedMsgIdRef.current = {};
    pendingUserMsgsRef.current = {};
    lastPromptBuiltAtRef.current = {};
    userTypingChatIdRef.current = null;
    setTypingCharByChat({});
    setStreamingByChat({});
    setGeneratingChats({});
    setSummarizingChats({});
    setPendingPrivateReply(null);
  }, []);

  const handleSwitchSession = useCallback(
    (targetSessionId: string) => {
      stopAllActiveActivity();
      const targetName =
        stateRef.current.sessions?.find((s) => s.id === targetSessionId)?.name || 'Session';
      updateState((prev) => {
        const synced = syncActiveSessionIntoState(prev);
        const target = synced.sessions?.find((s) => s.id === targetSessionId);
        if (!target) return synced;
        const savedStates = target.characterStates || {};
        const restoredChars = synced.characters.map((ch) => {
          const st = savedStates[ch.id];
          return {
            ...ch,
            mood: st?.mood || '',
            statusText: st?.statusText || '',
            presence: st?.presence || 'online',
            relationshipScore: st?.relationshipScore ?? 50,
            relationshipLabel: st?.relationshipLabel || 'Acquaintance',
          };
        });
        const nextPersonaId =
          target.activePersonaId && synced.personas.some((p) => p.id === target.activePersonaId)
            ? target.activePersonaId
            : synced.settings.activePersonaId;
        return {
          ...synced,
          activeSessionId: target.id,
          chats: target.chats || [],
          moments: target.moments || [],
          characters: restoredChars,
          settings: {
            ...synced.settings,
            activePersonaId: nextPersonaId,
          },
        };
      });
      setActiveChatId(null);
      setActiveTab('chats');
      showToast(`Active session: "${targetName}"`);
    },
    [showToast, stopAllActiveActivity, updateState],
  );

  const handleCreateSession = useCallback(
    (data: {
      name: string;
      description: string;
      characterIds: string[];
      activePersonaId?: string;
    }) => {
      stopAllActiveActivity();
      const now = Date.now();
      const newSession: RpSession = {
        id: createId('sess'),
        name: data.name,
        description: data.description,
        characterIds: data.characterIds,
        chats: [],
        characterStates: {},
        activePersonaId: data.activePersonaId,
        createdAt: now,
        updatedAt: now,
      };
      updateState((prev) => {
        const synced = syncActiveSessionIntoState(prev);
        const cleanChars = synced.characters.map((ch) => ({
          ...ch,
          mood: '',
          statusText: '',
          presence: 'online' as const,
          relationshipScore: 50,
          relationshipLabel: 'Acquaintance',
        }));
        const nextPersonaId =
          data.activePersonaId && synced.personas.some((p) => p.id === data.activePersonaId)
            ? data.activePersonaId
            : synced.settings.activePersonaId;
        return {
          ...synced,
          sessions: [newSession, ...(synced.sessions || [])],
          activeSessionId: newSession.id,
          chats: [],
          moments: [],
          characters: cleanChars,
          settings: {
            ...synced.settings,
            activePersonaId: nextPersonaId,
          },
        };
      });
      setActiveChatId(null);
      setActiveTab('chats');
      showToast(`Created & activated "${data.name}"`);
    },
    [showToast, stopAllActiveActivity, updateState],
  );

  const handleUpdateSession = useCallback(
    (
      sessionId: string,
      patch: { name: string; description: string; characterIds: string[]; activePersonaId?: string },
    ) => {
      updateState((prev) => {
        const synced = syncActiveSessionIntoState(prev);
        const isCurrent = (synced.activeSessionId || synced.sessions?.[0]?.id) === sessionId;
        return {
          ...synced,
          sessions: (synced.sessions || []).map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  name: patch.name,
                  description: patch.description,
                  characterIds: patch.characterIds,
                  activePersonaId: patch.activePersonaId,
                  updatedAt: Date.now(),
                }
              : s,
          ),
          ...(isCurrent &&
          patch.activePersonaId &&
          synced.personas.some((p) => p.id === patch.activePersonaId)
            ? {
                settings: {
                  ...synced.settings,
                  activePersonaId: patch.activePersonaId,
                },
              }
            : {}),
        };
      });
      showToast(`Updated "${patch.name}"`);
    },
    [showToast, updateState],
  );

  const handleDuplicateSession = useCallback(
    (sessionId: string) => {
      updateState((prev) => {
        const synced = syncActiveSessionIntoState(prev);
        const src = (synced.sessions || []).find((s) => s.id === sessionId);
        if (!src) return synced;
        const now = Date.now();
        const clone: RpSession = {
          ...JSON.parse(JSON.stringify(src)),
          id: createId('sess'),
          name: `${src.name} (Copy)`,
          createdAt: now,
          updatedAt: now,
        };
        return {
          ...synced,
          sessions: [...(synced.sessions || []), clone],
        };
      });
      showToast('Session duplicated.');
    },
    [showToast, updateState],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      const curSessions = stateRef.current.sessions || [];
      if (curSessions.length <= 1) return;
      const isDeletingActive =
        (stateRef.current.activeSessionId || curSessions[0]?.id) === sessionId;
      if (isDeletingActive) {
        stopAllActiveActivity();
        setActiveChatId(null);
      }
      updateState((prev) => {
        const synced = syncActiveSessionIntoState(prev);
        const remaining = (synced.sessions || []).filter((s) => s.id !== sessionId);
        if (remaining.length === 0) return synced;
        if (!isDeletingActive) {
          return { ...synced, sessions: remaining };
        }
        const fallback = remaining[0];
        const savedStates = fallback.characterStates || {};
        return {
          ...synced,
          sessions: remaining,
          activeSessionId: fallback.id,
          chats: fallback.chats || [],
          characters: synced.characters.map((ch) => {
            const st = savedStates[ch.id];
            return {
              ...ch,
              mood: st?.mood || '',
              statusText: st?.statusText || '',
              presence: st?.presence || 'online',
            };
          }),
        };
      });
      showToast('Session deleted.');
    },
    [showToast, stopAllActiveActivity, updateState],
  );

  const handleGenerateMoment = useCallback(
    async (characterId: string | 'random', kind: 'moment' | 'diary') => {
      if (generatingMoment) return;
      const cur = stateRef.current;
      const cast = getSessionCharacters(cur);
      if (cast.length === 0) return;
      const chosen =
        characterId === 'random'
          ? cast[Math.floor(Math.random() * cast.length)]
          : cast.find((c) => c.id === characterId) || cast[0];
      const persona =
        cur.personas.find((p) => p.id === cur.settings.activePersonaId) || cur.personas[0];
      const preset =
        cur.settings.presets.find((p) => p.id === cur.settings.activePresetId) ||
        cur.settings.presets[0];

      setGeneratingMoment(true);
      try {
        const raw = await generateChatCompletion({
          baseUrl: cur.settings.koboldUrl,
          apiKey: cur.settings.apiKey,
          modelName: cur.settings.modelName,
          messages: buildMomentPostMessages({
            character: chosen,
            persona,
            allChats: cur.chats,
            kind,
          }),
          preset: {
            ...preset,
            max_tokens: kind === 'diary' ? 260 : 160,
          },
        });
        const { cleanedText, actions } = extractAiActions(raw);
        const photoAct = actions.find((a) => a.type === 'photo');
        const cleanBody = cleanedText
          .replace(/<think>[\s\S]*?<\/think>/gi, '')
          .replace(/^\s*["“]|["”]\s*$/g, '')
          .trim();
        if (!cleanBody) return;

        const post: MomentPost = {
          id: createId('mom'),
          authorId: chosen.id,
          authorName: chosen.alias || chosen.name,
          content: cleanBody,
          photoCaption: photoAct && photoAct.type === 'photo' ? photoAct.description : undefined,
          mood: chosen.mood,
          kind,
          likes: [],
          comments: [],
          timestamp: Date.now(),
        };
        updateState((prev) => ({
          ...prev,
          moments: [post, ...(prev.moments || [])],
        }));
        showToast(
          kind === 'diary'
            ? `📖 ${chosen.alias || chosen.name} wrote a diary entry`
            : `✨ ${chosen.alias || chosen.name} posted a new Moment`,
        );
      } catch (err) {
        showToast((err as Error)?.message || 'Failed to generate Moment');
      } finally {
        setGeneratingMoment(false);
      }
    },
    [generatingMoment, showToast, updateState],
  );

  const handleTriggerMomentReactions = useCallback(
    async (postId: string) => {
      if (generatingMoment) return;
      const cur = stateRef.current;
      const post = (cur.moments || []).find((p) => p.id === postId);
      if (!post) return;
      const cast = getSessionCharacters(cur).filter((c) => c.id !== post.authorId);
      if (cast.length === 0) return;

      const persona =
        cur.personas.find((p) => p.id === cur.settings.activePersonaId) || cur.personas[0];
      const preset =
        cur.settings.presets.find((p) => p.id === cur.settings.activePresetId) ||
        cur.settings.presets[0];

      // Pick 1-2 characters who haven't commented yet (or random)
      const shuffled = [...cast].sort(() => Math.random() - 0.5).slice(0, Math.min(2, cast.length));
      setGeneratingMoment(true);
      try {
        for (const ch of shuffled) {
          const latestPost = (stateRef.current.moments || []).find((p) => p.id === postId) || post;
          const raw = await generateChatCompletion({
            baseUrl: cur.settings.koboldUrl,
            apiKey: cur.settings.apiKey,
            modelName: cur.settings.modelName,
            messages: buildMomentCommentMessages({
              character: ch,
              persona,
              post: latestPost,
            }),
            preset: { ...preset, max_tokens: 90 },
          });
          const text = raw
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .replace(/^\s*["“]|["”]\s*$/g, '')
            .trim();
          const newComment: MomentComment | null = text
            ? {
                id: createId('mc'),
                authorId: ch.id,
                authorName: ch.alias || ch.name,
                content: text,
                timestamp: Date.now(),
              }
            : null;
          const likesPost = Math.random() < 0.7;
          updateState((prev) => ({
            ...prev,
            moments: (prev.moments || []).map((p) => {
              if (p.id !== postId) return p;
              const nextLikes =
                likesPost && !p.likes.includes(ch.id) ? [...p.likes, ch.id] : p.likes;
              return {
                ...p,
                likes: nextLikes,
                comments: newComment ? [...p.comments, newComment] : p.comments,
              };
            }),
          }));
        }
      } catch {
        // ignore
      } finally {
        setGeneratingMoment(false);
      }
    },
    [generatingMoment, updateState],
  );

  const activeSession = getActiveSession(state);
  const sessionCharacters = getSessionCharacters(state);
  const sessionChats = getSessionVisibleChats(state);
  const worldScenes = state.chats.filter((c) => c.type === 'scene');
  const worldUnread = worldScenes.reduce((sum, s) => sum + s.unreadCount, 0);
  const activeChat = sessionChats.find((c) => c.id === activeChatId) || null;
  const totalUnread = sessionChats.reduce((sum, c) => sum + c.unreadCount, 0);

  // Keep the installed app / browser app badge in sync with unread chats
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (totalUnread > 0 && typeof nav.setAppBadge === 'function') {
        void nav.setAppBadge(totalUnread).catch(() => {});
      } else if (totalUnread === 0 && typeof nav.clearAppBadge === 'function') {
        void nav.clearAppBadge().catch(() => {});
      }
    } catch {
      // Badge API not supported in this browser/WebView
    }
  }, [totalUnread]);

  const activePersona =
    state.personas.find((p) => p.id === state.settings.activePersonaId) || state.personas[0];

  const typingNamesByChat: Record<string, string | null> = {};
  for (const [cid, ch] of Object.entries(typingCharByChat)) {
    typingNamesByChat[cid] = ch ? ch.alias || ch.name : null;
  }

  const mobileInChat = activeTab === 'chats' && Boolean(activeChat);

  return (
    <div className={`app-shell ${mobileInChat ? 'mobile-in-chat' : ''}`}>
      {/* DESKTOP LEFT RAIL (WeChat Desktop style) */}
      <aside className="desktop-rail">
        <div
          style={{ marginBottom: 12, cursor: 'pointer' }}
          title={activePersona?.name || 'Profile'}
          onClick={() => setActiveTab('me')}
        >
          <Avatar src={activePersona?.avatar} name={activePersona?.name || 'You'} size={38} />
        </div>

        <button
          className={`rail-btn ${activeTab === 'chats' ? 'active' : ''}`}
          title="Chats"
          onClick={() => setActiveTab('chats')}
        >
          <MessageCircle size={22} />
          {totalUnread > 0 && <span className="unread-badge">{totalUnread}</span>}
        </button>

        <button
          className={`rail-btn ${activeTab === 'world' ? 'active' : ''}`}
          title="Real World (In-Person)"
          onClick={() => setActiveTab('world')}
        >
          <Building2 size={21} />
          {worldUnread > 0 && <span className="unread-badge">{worldUnread}</span>}
        </button>

        <button
          className={`rail-btn ${activeTab === 'moments' ? 'active' : ''}`}
          title="Moments & Character Diary"
          onClick={() => setActiveTab('moments')}
        >
          <Compass size={21} />
        </button>

        <button
          className={`rail-btn ${activeTab === 'contacts' ? 'active' : ''}`}
          title="Contacts"
          onClick={() => setActiveTab('contacts')}
        >
          <Users size={22} />
        </button>

        <button
          className={`rail-btn ${activeTab === 'sessions' ? 'active' : ''}`}
          title={`Sessions (${activeSession?.name || 'Main'})`}
          onClick={() => setActiveTab('sessions')}
        >
          <Layers size={21} />
        </button>

        <div className="rail-spacer" />

        <button
          className={`rail-btn ${activeTab === 'me' ? 'active' : ''}`}
          title="Settings"
          onClick={() => setActiveTab('me')}
        >
          <Settings size={21} />
        </button>
      </aside>

      {/* SIDEBAR COLUMN (Chats / Contacts) */}
      {activeTab !== 'me' &&
        activeTab !== 'sessions' &&
        activeTab !== 'world' &&
        activeTab !== 'moments' && (
        <section className="sidebar-panel">
          {activeTab === 'chats' ? (
            <ChatList
              chats={sessionChats}
              characters={sessionCharacters}
              activeChatId={activeChatId}
              activeUserName={activePersona?.name || 'You'}
              typingByChat={typingNamesByChat}
              koboldOnline={koboldStatus.online}
              doNotDisturb={Boolean(state.settings.doNotDisturb)}
              livelyMode={Boolean(state.settings.livelyMode)}
              customModeEnabled={Boolean(state.settings.customModeEnabled)}
              onToggleDnd={() => {
                const next = !state.settings.doNotDisturb;
                updateState((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    doNotDisturb: next,
                    ...(next ? { livelyMode: false } : {}),
                  },
                }));
                showToast(next ? 'Do Not Disturb ON' : 'Do Not Disturb OFF');
              }}
              onToggleLively={() => {
                const next = !state.settings.livelyMode;
                updateState((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    livelyMode: next,
                    ...(next ? { doNotDisturb: false } : {}),
                  },
                }));
                showToast(next ? 'Lively Mode ON ⚡' : 'Lively Mode OFF');
              }}
              onToggleCustomMode={() => {
                const addon = getLocalModeAddon();
                const next = !state.settings.customModeEnabled;
                updateState((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    customModeEnabled: next,
                  },
                }));
                if (addon) {
                  showToast(next ? addon.toastOn : addon.toastOff);
                }
              }}
              onSelectChat={(id) => {
                setActiveChatId(id);
                updateChatById(id, (c) => ({ ...c, unreadCount: 0 }));
              }}
              onOpenCreateGroup={() => setCreateGroupOpen(true)}
              onImportCards={handleImportCards}
              onOpenNewContact={() => setEditingCharacter('new')}
            />
          ) : (
            <ContactsView
              characters={sessionCharacters}
              onImportCards={handleImportCards}
              onOpenNewContact={() => setEditingCharacter('new')}
              onEditContact={(card) => setEditingCharacter(card)}
              onStartDm={handleStartDm}
              onOpenCreateGroup={() => setCreateGroupOpen(true)}
            />
          )}
        </section>
      )}

      {/* MAIN CONTENT PANEL */}
      <main
        className={`main-panel ${
          activeTab !== 'me' &&
          activeTab !== 'sessions' &&
          activeTab !== 'world' &&
          activeTab !== 'moments'
            ? 'chat-pane'
            : ''
        }`}
      >
        {activeTab === 'moments' ? (
          <MomentsView
            posts={state.moments || []}
            characters={sessionCharacters}
            activePersona={activePersona}
            isGenerating={generatingMoment}
            onCreateUserPost={(content, photoDataUrl) => {
              const post: MomentPost = {
                id: createId('mom'),
                authorId: 'user',
                authorName: activePersona?.name || 'You',
                content,
                photoDataUrl,
                kind: 'moment',
                likes: [],
                comments: [],
                timestamp: Date.now(),
              };
              updateState((prev) => ({
                ...prev,
                moments: [post, ...(prev.moments || [])],
              }));
              // Automatically let 1-2 characters react shortly after user posts
              if (stateRef.current.settings.behavior.autoReplyEnabled) {
                window.setTimeout(() => {
                  handleTriggerMomentReactions(post.id);
                }, 1400);
              }
            }}
            onGenerateCharPost={handleGenerateMoment}
            onToggleLike={(postId) =>
              updateState((prev) => ({
                ...prev,
                moments: (prev.moments || []).map((p) => {
                  if (p.id !== postId) return p;
                  const has = p.likes.includes('user');
                  return {
                    ...p,
                    likes: has ? p.likes.filter((x) => x !== 'user') : [...p.likes, 'user'],
                  };
                }),
              }))
            }
            onAddUserComment={(postId, content) => {
              const comment: MomentComment = {
                id: createId('mc'),
                authorId: 'user',
                authorName: activePersona?.name || 'You',
                content,
                timestamp: Date.now(),
              };
              updateState((prev) => ({
                ...prev,
                moments: (prev.moments || []).map((p) =>
                  p.id === postId ? { ...p, comments: [...p.comments, comment] } : p,
                ),
              }));
            }}
            onTriggerCharReactions={handleTriggerMomentReactions}
            onDeletePost={(postId) =>
              updateState((prev) => ({
                ...prev,
                moments: (prev.moments || []).filter((p) => p.id !== postId),
              }))
            }
          />
        ) : activeTab === 'world' ? (
          <WorldView
            scenes={worldScenes}
            activeSceneId={activeSceneId}
            allCharacters={sessionCharacters}
            activePersona={activePersona}
            typingCharacter={activeSceneId ? typingCharByChat[activeSceneId] || null : null}
            streamingState={activeSceneId ? streamingByChat[activeSceneId] || null : null}
            isGenerating={Boolean(activeSceneId && generatingChats[activeSceneId])}
            onSelectScene={(id) => {
              setActiveSceneId(id);
              if (id) {
                updateChatById(id, (c) => ({ ...c, unreadCount: 0 }));
              }
            }}
            onCreateScene={(title, description) => {
              const now = Date.now();
              const newScene: ChatSession = {
                id: createId('scene'),
                type: 'scene',
                title,
                memberIds: [],
                chatScenario: description,
                chatMemory: '',
                messages: [],
                unreadCount: 0,
                lastActivityAt: now,
                createdAt: now,
              };
              updateState((prev) => ({ ...prev, chats: [...prev.chats, newScene] }));
              setActiveSceneId(newScene.id);
              showToast(`Created location "${title}"`);
            }}
            onDeleteScene={(sceneId) => {
              if (worldScenes.length <= 1) return;
              stopGeneration(sceneId);
              updateState((prev) => ({
                ...prev,
                chats: prev.chats.filter((c) => c.id !== sceneId),
              }));
              setActiveSceneId(worldScenes.find((s) => s.id !== sceneId)?.id || null);
            }}
            onUpdateScene={(sceneId, patch) => updateChatById(sceneId, (c) => ({ ...c, ...patch }))}
            onTogglePresent={(sceneId, characterId, enter) => {
              const ch = stateRef.current.characters.find((c) => c.id === characterId);
              const sc = stateRef.current.chats.find((c) => c.id === sceneId);
              if (!ch || !sc) return;
              const name = ch.alias || ch.name;
              const now = Date.now();
              const sysMsg: ChatMessage = {
                id: createId('sys'),
                senderId: 'system',
                senderName: 'System',
                content: enter
                  ? `${name} walked into ${sc.title}`
                  : `${name} left ${sc.title}`,
                timestamp: now,
              };
              updateChatById(sceneId, (c) => ({
                ...c,
                memberIds: enter
                  ? c.memberIds.includes(characterId)
                    ? c.memberIds
                    : [...c.memberIds, characterId]
                  : c.memberIds.filter((id) => id !== characterId),
                messages: [...c.messages, sysMsg],
                lastActivityAt: now,
              }));
              if (enter && stateRef.current.settings.behavior.autoReplyEnabled) {
                window.setTimeout(() => {
                  if (!abortControllersRef.current[sceneId]) {
                    triggerReply(sceneId, 'normal', { specificCharacterId: characterId });
                  }
                }, 700);
              }
            }}
            onSendAction={(sceneId, text) => handleSendMessage(sceneId, text)}
            onTriggerSceneReply={(sceneId, mode, targetMsgId) => {
              const sc = stateRef.current.chats.find((c) => c.id === sceneId);
              if (!sc) return;
              if (mode === 'continue' && targetMsgId) {
                const target = sc.messages.find((m) => m.id === targetMsgId);
                triggerReply(sceneId, 'continue', { specificCharacterId: target?.senderId });
              } else {
                triggerReply(sceneId, 'normal');
              }
            }}
            onRegenerateMessage={(sceneId, msgId) => handleRegenerateMessage(sceneId, msgId)}
            onEditMessage={(sceneId, msgId, newContent) =>
              updateChatById(sceneId, (c) => ({
                ...c,
                messages: c.messages.map((m) =>
                  m.id === msgId ? { ...m, content: newContent, edited: true } : m,
                ),
              }))
            }
            onDeleteMessage={(sceneId, msgId) =>
              updateChatById(sceneId, (c) => ({
                ...c,
                messages: c.messages.filter((m) => m.id !== msgId),
              }))
            }
            onClearScene={(sceneId) => {
              stopGeneration(sceneId);
              updateChatById(sceneId, (c) => ({
                ...c,
                messages: [],
                chatMemory: '',
                lastSummarizedCount: 0,
              }));
              showToast('Scene cleared.');
            }}
            onStopGeneration={(sceneId) => stopGeneration(sceneId)}
          />
        ) : activeTab === 'sessions' ? (
          <SessionsView
            sessions={state.sessions || []}
            activeSessionId={activeSession?.id || ''}
            activeChatsCount={sessionChats.length}
            activeMessagesCount={sessionChats.reduce((acc, c) => acc + c.messages.length, 0)}
            allCharacters={state.characters}
            personas={state.personas}
            onSwitchSession={handleSwitchSession}
            onCreateSession={handleCreateSession}
            onUpdateSession={handleUpdateSession}
            onDuplicateSession={handleDuplicateSession}
            onDeleteSession={handleDeleteSession}
          />
        ) : activeTab === 'me' ? (
          <SettingsView
            state={state}
            koboldStatus={koboldStatus}
            onTestKobold={testKobold}
            onTriggerLivingWorld={() => {
              triggerLivingWorldEvent(true);
              showToast('Triggered Living World event...');
            }}
            onUpdateSettings={(patch: Partial<AppSettings>) =>
              updateState((prev) => ({
                ...prev,
                settings: { ...prev.settings, ...patch },
              }))
            }
            onSavePersonas={(personas: UserPersona[], activePersonaId?: string) =>
              updateState((prev) => ({
                ...prev,
                personas,
                settings: {
                  ...prev.settings,
                  activePersonaId: activePersonaId ?? prev.settings.activePersonaId,
                },
              }))
            }
            onSaveLorebook={(entries: LoreEntry[]) =>
              updateState((prev) => ({
                ...prev,
                lorebook: entries,
              }))
            }
            onSaveStickers={(items: StickerItem[]) =>
              updateState((prev) => ({
                ...prev,
                stickers: items,
              }))
            }
            onExportBackup={() => {
              exportStateAsJsonFile(syncActiveSessionIntoState(state));
              showToast('Backup exported.');
            }}
            onImportBackup={async (file) => {
              try {
                const imported = await importStateFromJsonFile(file);
                setState(imported);
                setActiveChatId(null);
                showToast('Backup imported successfully.');
              } catch {
                showToast('Invalid backup JSON file.');
              }
            }}
            onResetAllChats={() => {
              Object.values(abortControllersRef.current).forEach((ctrl) => ctrl.abort());
              abortControllersRef.current = {};
              Object.values(autoReplyTimersRef.current).forEach((id) => window.clearTimeout(id));
              autoReplyTimersRef.current = {};
              Object.values(emojiTimersRef.current).forEach((id) => window.clearTimeout(id));
              emojiTimersRef.current = {};
              summarizingRef.current = {};
              moodRefreshCounterRef.current = {};
              idleNudgeCountRef.current = {};
              idleCheckedMsgIdRef.current = {};
              pendingUserMsgsRef.current = {};
              lastPromptBuiltAtRef.current = {};
              setTypingCharByChat({});
              setStreamingByChat({});
              setGeneratingChats({});
              setSummarizingChats({});
              updateState((prev) => ({
                ...prev,
                characters: prev.characters.map((ch) => ({
                  ...ch,
                  mood: '',
                  statusText: '',
                  presence: 'online',
                })),
                chats: prev.chats.map((c) => ({
                  ...c,
                  messages: [],
                  chatMemory: '',
                  lastSummarizedCount: 0,
                  unreadCount: 0,
                  unmutedRecently: false,
                })),
              }));
              showToast('All chats, memories & character states reset.');
            }}
          />
        ) : activeChat ? (
          <ChatWindow
            chat={activeChat}
            globalWallpaper={state.settings.wallpaper}
            allCharacters={sessionCharacters}
            stickers={state.stickers}
            onAddSticker={(item) =>
              updateState((prev) => ({
                ...prev,
                stickers: [item, ...prev.stickers],
              }))
            }
            personas={state.personas}
            defaultPersonaId={state.settings.activePersonaId}
            typingCharacter={typingCharByChat[activeChat.id] || null}
            streamingState={streamingByChat[activeChat.id] || null}
            showFullReply={state.settings.showFullReply === true}
            isGenerating={Boolean(generatingChats[activeChat.id])}
            isSummarizing={Boolean(summarizingChats[activeChat.id])}
            ttsBaseUrl={state.settings.ttsUrl?.trim() || ''}
            onNotify={(msg) => showToast(msg)}
            onBackMobile={() => setActiveChatId(null)}
            onSendMessage={(text, replyToId, media) =>
              handleSendMessage(activeChat.id, text, replyToId, media)
            }
            onUserTypingChange={handleUserTypingChange}
            onTriggerReply={(mode, targetMsgId) => {
              if (mode === 'continue' && targetMsgId) {
                const target = activeChat.messages.find((m) => m.id === targetMsgId);
                triggerReply(activeChat.id, 'continue', {
                  specificCharacterId: target?.senderId,
                });
              } else {
                triggerReply(activeChat.id, mode || 'normal');
              }
            }}
            onRegenerateMessage={(msgId) => handleRegenerateMessage(activeChat.id, msgId)}
            onStopGeneration={() => stopGeneration(activeChat.id)}
            onSummarizeMemory={() => summarizeChatMemory(activeChat.id, true)}
            onEditMessage={(msgId, newContent) =>
              updateChatById(activeChat.id, (c) => ({
                ...c,
                messages: c.messages.map((m) =>
                  m.id === msgId ? { ...m, content: newContent, edited: true } : m,
                ),
              }))
            }
            onDeleteMessage={(msgId) =>
              updateChatById(activeChat.id, (c) => ({
                ...c,
                messages: c.messages.filter((m) => m.id !== msgId),
              }))
            }
            onTogglePinMessage={(msgId) =>
              updateChatById(activeChat.id, (c) => ({
                ...c,
                messages: c.messages.map((m) =>
                  m.id === msgId ? { ...m, pinned: !m.pinned } : m,
                ),
              }))
            }
            onToggleReaction={(msgId, emoji) => {
              const targetMsg = activeChat.messages.find((m) => m.id === msgId);
              const existing = targetMsg?.reactions || [];
              const alreadyHas = existing.some((r) => r.emoji === emoji && r.byId === 'user');

              updateChatById(activeChat.id, (c) => ({
                ...c,
                messages: c.messages.map((m) => {
                  if (m.id !== msgId) return m;
                  const curReactions = m.reactions || [];
                  const next = alreadyHas
                    ? curReactions.filter((r) => !(r.emoji === emoji && r.byId === 'user'))
                    : [...curReactions, { emoji, byId: 'user' }];
                  return { ...m, reactions: next };
                }),
              }));

              // Trigger character reaction when adding a new emoji reaction
              if (!alreadyHas && targetMsg && stateRef.current.settings.behavior.reactToEmojiEnabled) {
                const cid = activeChat.id;
                idleNudgeCountRef.current[cid] = 0;
                if (emojiTimersRef.current[cid]) {
                  window.clearTimeout(emojiTimersRef.current[cid]);
                }
                emojiTimersRef.current[cid] = window.setTimeout(() => {
                  delete emojiTimersRef.current[cid];
                  triggerReply(cid, 'emoji_reaction', {
                    reactionContext: { emoji, targetMessage: targetMsg },
                    specificCharacterId:
                      targetMsg.senderId !== 'user' ? targetMsg.senderId : undefined,
                  });
                }, 1600);
              }
            }}
            onOpenForward={(msg) => setForwardingMessage(msg)}
            onUpdateChat={(patch) => updateChatById(activeChat.id, (c) => ({ ...c, ...patch }))}
            onClearChat={() => {
              const cid = activeChat.id;
              stopGeneration(cid);
              idleNudgeCountRef.current[cid] = 0;
              delete idleCheckedMsgIdRef.current[cid];
              delete pendingUserMsgsRef.current[cid];
              updateState((prev) => ({
                ...prev,
                characters:
                  activeChat.type === 'dm'
                    ? prev.characters.map((ch) =>
                        activeChat.memberIds.includes(ch.id)
                          ? { ...ch, mood: '', statusText: '', presence: 'online' }
                          : ch,
                      )
                    : prev.characters,
                chats: prev.chats.map((c) =>
                  c.id === cid
                    ? {
                        ...c,
                        messages: [],
                        chatMemory: '',
                        lastSummarizedCount: 0,
                        unreadCount: 0,
                        unmutedRecently: false,
                      }
                    : c,
                ),
              }));
              showToast('Chat messages & memory cleared.');
            }}
            onDeleteChat={() => {
              stopGeneration(activeChat.id);
              updateState((prev) => ({
                ...prev,
                chats: prev.chats.filter((c) => c.id !== activeChat.id),
              }));
              setActiveChatId(null);
            }}
            onToggleGroupMember={(characterId, add) => {
              const targetChar = stateRef.current.characters.find((c) => c.id === characterId);
              if (!targetChar) return;
              const actorName = activePersona?.name || 'You';
              const displayName = targetChar.alias || targetChar.name;
              const now = Date.now();
              const eventMsg: ChatMessage = {
                id: createId('sys'),
                senderId: 'system',
                senderName: 'System',
                content: add
                  ? `${actorName} added ${displayName} to the group`
                  : `${actorName} removed ${displayName} from the group`,
                timestamp: now,
              };

              updateChatById(activeChat.id, (c) => {
                const nextIds = add
                  ? c.memberIds.includes(characterId)
                    ? c.memberIds
                    : [...c.memberIds, characterId]
                  : c.memberIds.filter((id) => id !== characterId);
                return {
                  ...c,
                  memberIds: nextIds,
                  messages: [...c.messages, eventMsg],
                  lastActivityAt: now,
                };
              });

              // Let the group (including the newly added member!) react naturally
              if (stateRef.current.settings.behavior.autoReplyEnabled) {
                const cid = activeChat.id;
                window.setTimeout(() => {
                  triggerReply(cid, 'normal');
                }, 800);
              }
            }}
            onOpenCharacterEditor={(char) => setEditingCharacter(char)}
            onStartDm={handleStartDm}
            pendingPrivateReply={
              pendingPrivateReply?.targetChatId === activeChat.id
                ? pendingPrivateReply.quote
                : null
            }
            onClearPrivateReply={() => setPendingPrivateReply(null)}
            onReplyPrivately={(msg) => {
              const dmId = handleStartDm(msg.senderId);
              if (dmId) {
                setPendingPrivateReply({
                  targetChatId: dmId,
                  quote: {
                    chatTitle: activeChat.title || 'Group',
                    senderName: msg.senderName,
                    content: msg.content,
                  },
                });
              }
            }}
          />
        ) : (
          <div className="empty-state">
            <MessageCircle size={54} strokeWidth={1.1} opacity={0.2} />
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM TAB BAR */}
      <nav className="mobile-tabbar">
        <button
          className={`mobile-tab-btn ${activeTab === 'chats' ? 'active' : ''}`}
          onClick={() => setActiveTab('chats')}
        >
          <div style={{ position: 'relative' }}>
            <MessageCircle size={21} />
            {totalUnread > 0 && <span className="unread-badge">{totalUnread}</span>}
          </div>
          <span>Chats</span>
        </button>

        <button
          className={`mobile-tab-btn ${activeTab === 'world' ? 'active' : ''}`}
          onClick={() => setActiveTab('world')}
        >
          <div style={{ position: 'relative' }}>
            <Building2 size={21} />
            {worldUnread > 0 && <span className="unread-badge">{worldUnread}</span>}
          </div>
          <span>World</span>
        </button>

        <button
          className={`mobile-tab-btn ${activeTab === 'moments' ? 'active' : ''}`}
          onClick={() => setActiveTab('moments')}
        >
          <Compass size={21} />
          <span>Moments</span>
        </button>

        <button
          className={`mobile-tab-btn ${activeTab === 'contacts' ? 'active' : ''}`}
          onClick={() => setActiveTab('contacts')}
        >
          <Users size={21} />
          <span>Contacts</span>
        </button>

        <button
          className={`mobile-tab-btn ${activeTab === 'sessions' ? 'active' : ''}`}
          onClick={() => setActiveTab('sessions')}
        >
          <Layers size={21} />
          <span>Sessions</span>
        </button>

        <button
          className={`mobile-tab-btn ${activeTab === 'me' ? 'active' : ''}`}
          onClick={() => setActiveTab('me')}
        >
          <Settings size={21} />
          <span>Me</span>
        </button>
      </nav>

      {/* MODALS */}
      {createGroupOpen && (
        <CreateGroupModal
          characters={sessionCharacters}
          onClose={() => setCreateGroupOpen(false)}
          onCreate={handleCreateGroup}
        />
      )}

      {editingCharacter && (
        <CharacterEditorModal
          initial={editingCharacter === 'new' ? null : editingCharacter}
          ttsBaseUrl={state.settings.ttsUrl?.trim() || ''}
          onClose={() => setEditingCharacter(null)}
          onSave={(card) => {
            updateState((prev) => {
              const exists = prev.characters.some((c) => c.id === card.id);
              const activeSessId = prev.activeSessionId || prev.sessions?.[0]?.id;
              return {
                ...prev,
                characters: exists
                  ? prev.characters.map((c) => (c.id === card.id ? card : c))
                  : [card, ...prev.characters],
                ...(exists
                  ? {}
                  : {
                      sessions: prev.sessions?.map((s) =>
                        s.id === activeSessId
                          ? {
                              ...s,
                              characterIds: Array.from(new Set([...s.characterIds, card.id])),
                            }
                          : s,
                      ),
                    }),
              };
            });
            showToast(`Saved "${card.alias || card.name}"`);
          }}
          onDelete={(id) => {
            updateState((prev) => ({
              ...prev,
              characters: prev.characters.filter((c) => c.id !== id),
            }));
            showToast('Contact deleted.');
          }}
          onStartChat={handleStartDm}
        />
      )}

      {forwardingMessage && activeChat && (
        <ForwardModal
          chats={state.chats}
          characters={state.characters}
          currentChatId={activeChat.id}
          onClose={() => setForwardingMessage(null)}
          onSelectChat={(targetChatId) => {
            const fwd: ChatMessage = {
              id: createId('msg'),
              senderId: 'user',
              senderName: activePersona?.name || 'You',
              content: forwardingMessage.content,
              timestamp: Date.now(),
              forwardedFrom: forwardingMessage.senderName,
            };
            updateChatById(targetChatId, (c) => ({
              ...c,
              messages: [...c.messages, fwd],
              lastActivityAt: fwd.timestamp,
            }));
            showToast('Message forwarded.');
          }}
        />
      )}

      <ConfirmHost />
      <PromptHost />

      {toast && (
        <div
          className="toast-banner"
          style={toast.chatId ? { cursor: 'pointer', borderColor: 'var(--wechat-green)' } : undefined}
          onClick={() => {
            if (toast.chatId) {
              const target = stateRef.current.chats.find((c) => c.id === toast.chatId);
              if (target?.type === 'scene') {
                setActiveTab('world');
                setActiveSceneId(toast.chatId);
              } else {
                setActiveTab('chats');
                setActiveChatId(toast.chatId);
              }
              updateChatById(toast.chatId, (c) => ({ ...c, unreadCount: 0 }));
              setToast(null);
            }
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
