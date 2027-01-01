import type {
  BehaviorSettings,
  CharacterCard,
  ChatMessage,
  ChatSession,
  LoreEntry,
  MomentPost,
  PromptTemplates,
  StickerItem,
  UserPersona,
} from '../types';
import { formatDurationHuman, getCurrentTimeContext } from '../utils/id';
import { getLocalModeAddon } from '../utils/localAddon';
import type { OpenAIContentPart, OpenAIMessage } from './kobold';

function replaceMacros(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi'), value);
  }
  return out;
}

function getDisplayName(char: CharacterCard): string {
  return char.name;
}

function matchLorebookEntries(params: {
  lorebook: LoreEntry[];
  characterId: string;
  recentMessages: ChatMessage[];
  maxEntries?: number;
}): LoreEntry[] {
  const { lorebook, characterId, recentMessages, maxEntries = 3 } = params;
  if (!lorebook || lorebook.length === 0) return [];

  const scanText = recentMessages
    .slice(-4)
    .map((m) => m.content)
    .join('\n');
  if (!scanText.trim()) return [];

  const matched: LoreEntry[] = [];
  for (const entry of lorebook) {
    if (!entry.enabled || !entry.content.trim()) continue;
    if (entry.characterIds && entry.characterIds.length > 0 && !entry.characterIds.includes(characterId)) {
      continue;
    }
    const hits = entry.keywords.some((kw) => {
      const cleanKw = kw.trim();
      if (cleanKw.length < 2) return false;
      // Non-ASCII / CJK keywords cannot use JS ASCII \b word boundaries
      if (/[^\x00-\x7F]/.test(cleanKw)) {
        return scanText.toLowerCase().includes(cleanKw.toLowerCase());
      }
      const escaped = cleanKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(scanText);
    });
    if (hits) {
      matched.push(entry);
      if (matched.length >= maxEntries) break;
    }
  }
  return matched;
}

function buildCrossChatContext(params: {
  currentChat: ChatSession;
  character: CharacterCard;
  allChats: ChatSession[];
  moments?: MomentPost[];
  maxMessagesPerChat: number;
  userName: string;
}): string {
  const { currentChat, character, allChats, moments = [], maxMessagesPerChat, userName } = params;
  const isSceneTarget = currentChat.type === 'scene';
  const limit = Math.max(2, Math.min(16, isSceneTarget ? Math.max(10, maxMessagesPerChat) : maxMessagesPerChat));
  const maxChats = isSceneTarget ? 4 : 3;
  const maxMemChars = isSceneTarget ? 1000 : 600;

  // Only include OTHER chats where THIS character is a member (strict privacy isolation).
  // For in-person scenes, also include scenes where this character participated earlier even if they left the room!
  const related = allChats
    .filter(
      (c) =>
        c.id !== currentChat.id &&
        (c.memberIds.includes(character.id) ||
          (c.type === 'scene' && c.messages.some((m) => m.senderId === character.id))) &&
        (c.messages.length > 0 || Boolean(c.chatMemory?.trim())),
    )
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    .slice(0, maxChats);

  // Include recent Moments / Diary entries authored by this character (or user Moments they commented on)
  const recentMoments = moments
    .filter(
      (p) =>
        Date.now() - p.timestamp < 24 * 3_600_000 &&
        (p.authorId === character.id ||
          (p.kind !== 'diary' &&
            (p.authorId === 'user' || p.comments.some((c) => c.authorId === character.id)))),
    )
    .slice(0, 2);

  if (related.length === 0 && recentMoments.length === 0) {
    return '(No recent activity in your other chats)';
  }

  const blocks: string[] = [];
  for (const c of related) {
    const label =
      c.type === 'dm'
        ? `Your Private DM with ${userName}`
        : c.type === 'char_dm'
          ? `Your Private DM "${c.title}" (${userName} is NOT in this chat)`
          : c.type === 'scene'
            ? `In-Person Scene at "${c.title || 'Office'}"`
            : `Group Chat "${c.title || 'Group'}"`;

    const sections: string[] = [`[${label}]`];

    if (c.chatMemory?.trim()) {
      const memChars = Array.from(c.chatMemory.trim());
      const memSnippet =
        memChars.length > maxMemChars
          ? `${memChars.slice(0, maxMemChars).join('')}...`
          : c.chatMemory.trim();
      sections.push(`  Memory Summary:\n  ${memSnippet.replace(/\n/g, '\n  ')}`);
    }

    const recent = c.messages.filter((m) => m.senderId !== 'system').slice(-limit);
    if (recent.length > 0) {
      const lines = recent.map((m) => {
        const who = m.senderId === 'user' ? userName : m.senderName;
        return `  ${who}: ${m.content}`;
      });
      sections.push(`  Recent Messages:\n${lines.join('\n')}`);
    }

    blocks.push(sections.join('\n'));
  }

  if (recentMoments.length > 0) {
    const mLines = recentMoments.map((p) => {
      const tag = p.kind === 'diary' ? 'Personal Diary' : 'Moment';
      const who = p.authorId === 'user' ? userName : p.authorName;
      return `  [${tag} by ${who}]: ${p.content.slice(0, 180)}`;
    });
    blocks.push(`[Recent Moments & Diary]\n${mLines.join('\n')}`);
  }

  return blocks.join('\n\n');
}

function buildMacros(params: {
  character: CharacterCard;
  persona: UserPersona;
  chat: ChatSession;
  prompts: PromptTemplates;
  allMembers: CharacterCard[];
  allCharacters: CharacterCard[];
  allChats: ChatSession[];
  moments?: MomentPost[];
  stickers: StickerItem[];
  behavior: BehaviorSettings;
  idleSeconds?: number;
  reactionContext?: { emoji: string; targetMessage: ChatMessage };
}): Record<string, string> {
  const {
    character,
    persona,
    chat,
    prompts,
    allMembers,
    allCharacters,
    allChats,
    moments = [],
    stickers,
    behavior,
    idleSeconds,
    reactionContext,
  } = params;
  const charName = getDisplayName(character);
  const userName = persona.name.trim() || 'You';

  const basePass = (s: string) =>
    s
      .replace(/\{\{\s*char\s*\}\}/gi, charName)
      .replace(/\{\{\s*user\s*\}\}/gi, userName);

  const otherMembers = allMembers
    .filter((m) => m.id !== character.id)
    .map((m) => m.name)
    .join(', ');

  const availableContacts = allCharacters
    .filter((c) => c.id !== character.id)
    .map((c) => (c.alias ? `${c.name} (${c.alias})` : c.name))
    .join(', ');

  const existingGroups = allChats
    .filter((c) => c.type === 'group' && c.memberIds.includes(character.id))
    .map((g) => {
      const mNames = g.memberIds
        .map((id) => allCharacters.find((ch) => ch.id === id)?.name)
        .filter(Boolean)
        .join(', ');
      return `"${g.title}" (${mNames})`;
    })
    .join('; ');

  const crossChatContext = behavior.crossChatAwarenessEnabled
    ? buildCrossChatContext({
        currentChat: chat,
        character,
        allChats,
        moments,
        maxMessagesPerChat: behavior.crossChatMaxMessages,
        userName,
      })
    : '(Disabled)';

  const lastMsg = chat.messages.filter((m) => m.senderId !== 'system').slice(-1)[0];
  const elapsedSinceLastSec = lastMsg
    ? Math.max(1, (Date.now() - lastMsg.timestamp) / 1000)
    : 0;

  // Shuffle stickers and move recently-used ones to the end to prevent first-item / copycat bias
  const recentStickerNames = new Set(
    chat.messages
      .slice(-8)
      .filter((m) => m.kind === 'sticker')
      .map((m) => m.content.trim().toLowerCase()),
  );
  const shuffledStickers = [...stickers].sort(() => Math.random() - 0.5);
  const freshStickers = shuffledStickers.filter(
    (s) => !recentStickerNames.has(s.name.trim().toLowerCase()),
  );
  const repeatedStickers = shuffledStickers.filter((s) =>
    recentStickerNames.has(s.name.trim().toLowerCase()),
  );
  const orderedStickerNames = [...freshStickers, ...repeatedStickers]
    .map((s) => s.name)
    .slice(0, 24);

  return {
    char: charName,
    user: userName,
    persona: persona.bio ? basePass(persona.bio) : '(No extra bio provided)',
    description: character.description ? basePass(character.description) : '',
    personality: character.personality ? `Personality: ${basePass(character.personality)}` : '',
    scenario: character.scenario ? basePass(character.scenario) : '',
    texting_notes: character.textingNotes
      ? `Texting Style Notes: ${basePass(character.textingNotes)}`
      : '',
    card_system_prompt: character.system_prompt ? basePass(character.system_prompt) : '',
    mes_example: character.mes_example ? basePass(character.mes_example) : '',
    chat_scenario:
      chat.type === 'group'
        ? chat.chatScenario
          ? `Group theme from name "${chat.title || 'Group'}". ${basePass(chat.chatScenario)}`
          : `This group chat is named "${chat.title || 'Group'}" — treat this group name as the main theme, purpose, and context guiding the conversation.`
        : chat.chatScenario
          ? basePass(chat.chatScenario)
          : '(Follow the natural flow and tone of the conversation)',
    chat_memory: chat.chatMemory ? basePass(chat.chatMemory) : '(None yet)',
    cross_chat_context: crossChatContext,
    available_contacts: availableContacts || '(No other contacts)',
    available_stickers:
      orderedStickerNames.length > 0 ? orderedStickerNames.join(', ') : '(None)',
    existing_groups: existingGroups || '(None yet)',
    first_mes: character.first_mes ? basePass(character.first_mes) : '',
    chat_title: chat.title || charName,
    members: otherMembers || charName,
    current_time: getCurrentTimeContext(),
    time_since_last_msg: lastMsg ? formatDurationHuman(elapsedSinceLastSec) : 'no prior messages',
    mood: character.mood?.trim() || 'neutral',
    status: character.statusText?.trim() || 'Online',
    idle_time: idleSeconds ? formatDurationHuman(idleSeconds) : 'a while',
    last_message: lastMsg ? lastMsg.content : '',
    bubble_delimiter: prompts.bubbleDelimiter || '|||',
    reaction_emoji: reactionContext?.emoji || '',
    reacted_message: reactionContext?.targetMessage?.content || '',
  };
}

function mergeContent(
  a: string | OpenAIContentPart[],
  b: string | OpenAIContentPart[],
): string | OpenAIContentPart[] {
  if (typeof a === 'string' && typeof b === 'string') {
    return `${a}\n${b}`;
  }
  const toParts = (c: string | OpenAIContentPart[]): OpenAIContentPart[] =>
    typeof c === 'string' ? [{ type: 'text', text: c }] : c;
  return [...toParts(a), ...toParts(b)];
}

/**
 * Merges consecutive messages with the same role so strict chat templates
 * (like Gemma 4 / Mistral) never fail on consecutive user or assistant turns.
 */
function normalizeAlternatingMessages(messages: OpenAIMessage[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      const content = msg.content.trim();
      if (!content) continue;
      const prev = out[out.length - 1];
      if (prev && prev.role === msg.role && msg.role !== 'system') {
        prev.content = mergeContent(prev.content, content);
      } else {
        out.push({ role: msg.role, content });
      }
    } else if (msg.content.length > 0) {
      const prev = out[out.length - 1];
      if (prev && prev.role === msg.role && msg.role !== 'system') {
        prev.content = mergeContent(prev.content, msg.content);
      } else {
        out.push({ role: msg.role, content: msg.content });
      }
    }
  }
  return out;
}

function formatMessageWithQuote(
  msg: ChatMessage,
  allMessages: ChatMessage[],
  includeSenderPrefix: boolean,
  userName: string,
): string {
  let prefix = '';
  if (msg.replyToId) {
    const replied = allMessages.find((m) => m.id === msg.replyToId);
    if (replied) {
      const chars = Array.from(replied.content);
      const snippet = chars.length > 70 ? `${chars.slice(0, 70).join('')}...` : replied.content;
      prefix = `[Replying to ${replied.senderName}: "${snippet}"] `;
    }
  } else if (msg.crossChatQuote) {
    const chars = Array.from(msg.crossChatQuote.content);
    const snippet =
      chars.length > 90 ? `${chars.slice(0, 90).join('')}...` : msg.crossChatQuote.content;
    prefix = `[Replying privately to ${msg.crossChatQuote.senderName}'s message in group "${msg.crossChatQuote.chatTitle}": "${snippet}"] `;
  }
  let mediaPrefix = '';
  if (msg.kind === 'voice') {
    const dur = msg.durationSec ? `0:${String(msg.durationSec).padStart(2, '0')}` : '0:05';
    mediaPrefix = `[Voice message ${dur}]: `;
  } else if (msg.kind === 'photo') {
    mediaPrefix = `[Photo sent]: `;
  } else if (msg.kind === 'sticker') {
    const stickerBody = `(sent sticker "${msg.content}")`;
    let stickerSuffix = '';
    if (msg.reactions && msg.reactions.length > 0) {
      const summary = msg.reactions
        .map((r) => `${r.byId === 'user' ? userName : r.byId} reacted ${r.emoji}`)
        .join(', ');
      stickerSuffix = ` [${summary}]`;
    }
    if (includeSenderPrefix) {
      return `[${msg.senderName}]: ${prefix}${stickerBody}${stickerSuffix}`;
    }
    return `${prefix}${stickerBody}${stickerSuffix}`;
  }

  let suffix = '';
  if (msg.reactions && msg.reactions.length > 0) {
    const summary = msg.reactions
      .map((r) => `${r.byId === 'user' ? userName : r.byId} reacted ${r.emoji}`)
      .join(', ');
    suffix = ` [${summary}]`;
  }
  if (includeSenderPrefix) {
    return `[${msg.senderName}]: ${prefix}${mediaPrefix}${msg.content}${suffix}`;
  }
  return `${prefix}${mediaPrefix}${msg.content}${suffix}`;
}

export function buildConversationMessages(params: {
  chat: ChatSession;
  character: CharacterCard;
  persona: UserPersona;
  prompts: PromptTemplates;
  behavior: BehaviorSettings;
  allMembers: CharacterCard[];
  allCharacters: CharacterCard[];
  allChats: ChatSession[];
  moments?: MomentPost[];
  lorebook?: LoreEntry[];
  stickers?: StickerItem[];
  contextMessages: number;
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
  customModeEnabled?: boolean;
}): OpenAIMessage[] {
  const {
    chat,
    character,
    persona,
    prompts,
    behavior,
    allMembers,
    allCharacters,
    allChats,
    moments = [],
    lorebook = [],
    stickers = [],
    contextMessages,
    mode,
    idleSeconds,
    userIsTyping,
    reactionContext,
    unseenUserMessages,
    allowGroupSkip = false,
    customModeEnabled = false,
  } = params;
  const localAddon = customModeEnabled ? getLocalModeAddon() : null;
  const macros = buildMacros({
    character,
    persona,
    chat,
    prompts,
    allMembers,
    allCharacters,
    allChats,
    moments,
    stickers,
    behavior,
    idleSeconds,
    reactionContext,
  });

  const isGroup = chat.type === 'group';
  const isCharDm = chat.type === 'char_dm';
  const isScene = chat.type === 'scene';
  const otherCharInDm = isCharDm ? allMembers.find((m) => m.id !== character.id) : undefined;

  const charDmTemplate = otherCharInDm
    ? `You are {{char}}, texting privately 1-on-1 with ${otherCharInDm.name} on a mobile messaging app (WeChat).
${macros.user} is NOT in this chat and cannot see your messages unless someone tells them later.

Core guidelines:
- Stay fully in character as {{char}}, keeping their authentic voice, quirks, and personality.
- Stay 100% emotionally and factually consistent with everything that just happened in your other chats (your DM with {{user}}, groups, and in-person scenes) — NEVER contradict decisions, breakups, promises, or feelings you just had in another chat!
- Reply ONLY as {{char}} directly to ${otherCharInDm.name} (never prefix with "{{char}}:").
- Write ONLY real phone texts (short, natural, spontaneous texts — NO *asterisk* or (parenthetical) physical narration).

[Character Profile: {{char}}]
{{description}}
{{personality}}
{{texting_notes}}
{{card_system_prompt}}

[Current Chat Context]
{{chat_scenario}}

[Memory / Notes]
{{chat_memory}}

[Recent Activity in Your Other Chats — STAY CONSISTENT WITH THIS]
{{cross_chat_context}}`
    : prompts.wechatSystemPrompt;

  const baseTemplate = chat.customSystemPrompt?.trim()
    ? chat.customSystemPrompt
    : isScene
      ? prompts.inPersonSystemPrompt
      : isCharDm
        ? charDmTemplate
        : isGroup
          ? prompts.groupSystemPrompt
          : prompts.wechatSystemPrompt;

  const systemParts: string[] = [replaceMacros(baseTemplate, macros).trim()];
  if (!isScene) {
    systemParts.push(replaceMacros(prompts.bubbleSplitInstruction, macros).trim());
  }

  // If user has an older saved template without {{cross_chat_context}}, still inject cross-chat context when enabled
  if (
    behavior.crossChatAwarenessEnabled &&
    !/\{\{\s*cross_chat_context\s*\}\}/i.test(baseTemplate) &&
    macros.cross_chat_context &&
    macros.cross_chat_context !== '(No recent activity in your other chats)'
  ) {
    systemParts.push(`[Recent Activity in Your Other Chats]\n${macros.cross_chat_context}`);
  }

  // Inject matched World Info / Lorebook entries (max 3, word-boundary, character-scoped)
  const recentForLore = chat.messages.filter((m) => m.senderId !== 'system').slice(-4);
  const matchedLore = matchLorebookEntries({
    lorebook,
    characterId: character.id,
    recentMessages: recentForLore,
    maxEntries: 3,
  });
  if (matchedLore.length > 0) {
    const loreLines = matchedLore.map((e) => `- ${e.title}: ${e.content.trim()}`).join('\n');
    systemParts.push(`[Shared World Info / Facts]\n${loreLines}`);
  }

  // Always inject real-world clock, physical presence & live character state
  const liveStateLines = [`Current local time: ${macros.current_time}`];
  const currentPhysicalScene = allChats.find(
    (c) => c.type === 'scene' && c.memberIds.includes(character.id),
  );
  if (isScene) {
    liveStateLines.push(
      `Physical location: You are physically inside "${chat.title}" with ${macros.user}${macros.members && macros.members !== macros.char ? ` and ${macros.members}` : ''}.`,
    );
  } else if (currentPhysicalScene) {
    liveStateLines.push(
      `Physical location: You are currently physically in "${currentPhysicalScene.title}" with ${macros.user} right now (you are just glancing at/texting on your phone — do NOT act like you are far away or narrate walking into ${currentPhysicalScene.title} again).`,
    );
  }
  if (behavior.dynamicStatusEnabled) {
    if (character.mood?.trim()) liveStateLines.push(`Your current emotional mood: ${character.mood.trim()}`);
    if (character.statusText?.trim()) liveStateLines.push(`Your current status: ${character.statusText.trim()}`);
  }
  if (typeof character.relationshipScore === 'number' || character.relationshipLabel?.trim()) {
    const score = typeof character.relationshipScore === 'number' ? character.relationshipScore : 50;
    const relLabel = character.relationshipLabel?.trim() || 'Acquaintance';
    liveStateLines.push(
      `Your current relationship with ${macros.user}: ${relLabel} (Affinity ${score}/100) — let this naturally color your warmth, trust, and reactions.`,
    );
  }
  if (chat.muted) {
    liveStateLines.push(
      `Notification status: ${macros.user} currently has this chat muted (they won't get alerts from you right now).`,
    );
  } else if (chat.unmutedRecently) {
    liveStateLines.push(
      `Notification status: ${macros.user} just unmuted you after having this chat muted! You can playfully notice or tease them about muting you if it fits ${macros.char}.`,
    );
  }

  // If this is a group chat and the user is chatting here while leaving THIS character's private DM unanswered
  if (isGroup && behavior.crossChatAwarenessEnabled) {
    const privateDm = allChats.find(
      (c) => c.type === 'dm' && c.memberIds.length === 1 && c.memberIds[0] === character.id,
    );
    const lastDmMsg = privateDm?.messages.filter((m) => m.senderId !== 'system').slice(-1)[0];
    const recentUserInGroup = chat.messages
      .filter((m) => m.senderId === 'user')
      .slice(-1)[0];

    if (
      lastDmMsg &&
      lastDmMsg.senderId === character.id &&
      recentUserInGroup &&
      recentUserInGroup.timestamp > lastDmMsg.timestamp
    ) {
      const dmAgeSec = (Date.now() - lastDmMsg.timestamp) / 1000;
      if (dmAgeSec >= 20 && dmAgeSec <= 6 * 3600) {
        const snippet =
          Array.from(lastDmMsg.content).length > 80
            ? `${Array.from(lastDmMsg.content).slice(0, 80).join('')}...`
            : lastDmMsg.content;
        liveStateLines.push(
          `Unanswered private DM: You texted ${macros.user} privately ${formatDurationHuman(dmAgeSec)} ago ("${snippet}") and they still haven't replied to your DM — yet they are texting here in this group! If it fits ${macros.char}'s personality, you may playfully call them out or tease them about leaving your DM on read.`,
        );
      }
    }
  }

  systemParts.push(`[Live Time & State]\n${liveStateLines.join('\n')}`);

  // Optional AI phone actions
  if (mode !== 'first_mes_adapter' && !isScene) {
    if (
      (behavior.aiEmojiReactionsEnabled ||
        behavior.richMediaEnabled ||
        behavior.dynamicStatusEnabled) &&
      prompts.aiRichActionsInstruction?.trim()
    ) {
      systemParts.push(replaceMacros(prompts.aiRichActionsInstruction, macros).trim());
    }
    if (behavior.allowAiCreateGroup && allCharacters.length > 1 && prompts.aiCreateGroupInstruction?.trim()) {
      systemParts.push(replaceMacros(prompts.aiCreateGroupInstruction, macros).trim());
    }
    if (isGroup && behavior.allowAiSideDm && prompts.aiSideDmInstruction?.trim()) {
      systemParts.push(replaceMacros(prompts.aiSideDmInstruction, macros).trim());
    }
  } else if (mode !== 'first_mes_adapter' && isScene && behavior.allowAiCreateGroup) {
    // Phone bridge inside Real World scenes: characters can pull out their phone to text groups, user's DM, or other contacts
    systemParts.push(
      `[Phone Bridge — Only if ${macros.char} uses their phone during this scene]
Other contacts on ${macros.char}'s phone: ${macros.available_contacts}.
Existing groups: ${macros.existing_groups}.
If ${macros.char} actually sends a message on their phone during this scene, append the exact tag at the very end (hidden from the scene, delivered live to the phone app):
- Text ${macros.user}'s private DM: [[SEND_DM: message]]
- Post in an existing group: [[SEND_GROUP: Exact Group Name | message]]
- DM another contact privately: [[DM_CHAR: ContactName | message]]
- Create a new group: [[CREATE_GROUP: Group Name | Contact1, Contact2 | first message]]
- Add/remove in a group: [[ADD_MEMBER: Exact Group Name | ContactName]] or [[REMOVE_MEMBER: Exact Group Name | ContactName]]`,
    );
  }

  // If user has an older saved template without {{card_system_prompt}}, still include the card's own system_prompt
  if (
    character.system_prompt?.trim() &&
    !/\{\{\s*card_system_prompt\s*\}\}/i.test(baseTemplate)
  ) {
    systemParts.push(replaceMacros(character.system_prompt, macros).trim());
  }

  if (character.post_history_instructions?.trim()) {
    systemParts.push(replaceMacros(character.post_history_instructions, macros).trim());
  }

  if (localAddon) {
    const customSys = prompts.customModePrompt?.trim()
      ? replaceMacros(prompts.customModePrompt, macros).trim()
      : localAddon.buildSystemBlock(macros.char, macros.user);
    systemParts.push(customSys);
  }

  const systemContent = systemParts.filter(Boolean).join('\n\n');

  if (mode === 'first_mes_adapter') {
    const adapterUserPrompt = replaceMacros(prompts.firstMesAdapterPrompt, macros).trim();
    return [
      { role: 'system', content: systemContent },
      {
        role: 'user',
        content:
          adapterUserPrompt ||
          `Start a casual WeChat conversation with ${macros.user} in 1-2 short text messages.`,
      },
    ];
  }

  const recent = chat.messages.slice(-Math.max(4, contextMessages));

  const history: OpenAIMessage[] = [];
  const visionCutoffIdx = Math.max(0, recent.length - 6);

  for (let i = 0; i < recent.length; i++) {
    const m = recent[i];
    if (m.senderId === 'system') {
      history.push({
        role: 'user',
        content: `[${isScene ? 'Scene Event' : 'Group Event'}: ${m.content}]`,
      });
      continue;
    }
    const formatted = formatMessageWithQuote(
      m,
      chat.messages,
      (isGroup || isCharDm || (isScene && allMembers.length > 1)) && m.senderId !== character.id,
      macros.user,
    );

    if (m.senderId === character.id) {
      history.push({
        role: 'assistant',
        content: formatMessageWithQuote(m, chat.messages, false, macros.user),
      });
    } else if (
      behavior.visionEnabled &&
      m.kind === 'photo' &&
      m.photoDataUrl &&
      /^data:image\/(jpeg|jpg|png);base64,/i.test(m.photoDataUrl) &&
      i >= visionCutoffIdx
    ) {
      // Send the actual image directly to KoboldCpp multimodal vision endpoint
      const parts: OpenAIContentPart[] = [
        { type: 'image_url', image_url: { url: m.photoDataUrl } },
        {
          type: 'text',
          text: m.content.trim()
            ? isGroup
              ? `[${m.senderName}] (attached a photo): ${m.content.trim()}`
              : `(attached a photo) ${m.content.trim()}`
            : isGroup
              ? `[${m.senderName}]: (sent a photo)`
              : `(sent a photo)`,
        },
      ];
      history.push({ role: 'user', content: parts });
    } else {
      history.push({
        role: 'user',
        content: formatted,
      });
    }
  }

  if (mode === 'idle_reaction') {
    const baseIdle = replaceMacros(prompts.idleReactionPrompt, macros).trim();
    const typingNote = userIsTyping
      ? `\n[Live App Status: You can see "${macros.user} is typing..." on your screen right now! Do NOT act like they disappeared or ignored you. Either wait patiently in silence by replying ONLY [[SKIP]], or react naturally in-character to seeing them actively typing right now (e.g. teasing them for typing a long reply, reacting to the suspense, etc., grounded in the current topic).]`
      : `\n[Live App Status: ${macros.user} is NOT typing right now (there is no typing indicator on screen). Do NOT say you see them typing.]`;

    // Check if the user recently texted in another shared chat (e.g. replying in a group while leaving this DM unread)
    let crossChatIdleNote = '';
    if (behavior.crossChatAwarenessEnabled) {
      const thisLastTs = recent[recent.length - 1]?.timestamp || 0;
      const fiveMinAgo = Date.now() - 5 * 60_000;
      const recentSharedActivity = allChats
        .filter((c) => c.id !== chat.id && c.memberIds.includes(character.id))
        .map((c) => {
          const lastUserInOther = [...c.messages]
            .reverse()
            .find(
              (m) =>
                m.senderId === 'user' &&
                m.timestamp >= Math.max(thisLastTs - 15_000, fiveMinAgo),
            );
          return lastUserInOther ? { chat: c, msg: lastUserInOther } : null;
        })
        .filter((x): x is { chat: ChatSession; msg: ChatMessage } => Boolean(x))
        .sort((a, b) => b.msg.timestamp - a.msg.timestamp)[0];

      if (recentSharedActivity) {
        const where =
          recentSharedActivity.chat.type === 'group'
            ? `the shared group chat "${recentSharedActivity.chat.title || 'Group'}"`
            : `your private DM`;
        crossChatIdleNote = `\n[Cross-Chat Observation: Even though ${macros.user} hasn't replied here yet, you literally just saw ${macros.user} active in ${where} (they said: "${recentSharedActivity.msg.content}"). Do NOT assume they are busy or away — take this into account naturally (e.g. playfully calling them out for texting in ${where} while leaving you on read here, or tying it into what they just said there).]`;
      }
    }

    history.push({
      role: 'user',
      content: `${baseIdle}${typingNote}${crossChatIdleNote}`,
    });
  } else if (mode === 'emoji_reaction') {
    history.push({
      role: 'user',
      content: replaceMacros(prompts.emojiReactionPrompt, macros).trim(),
    });
  } else if (mode === 'living_world') {
    const lwTemplate = isGroup ? prompts.livingWorldGroupPrompt : prompts.livingWorldDmPrompt;
    history.push({
      role: 'user',
      content: replaceMacros(lwTemplate, macros).trim(),
    });
  } else if (mode === 'continue') {
    history.push({
      role: 'user',
      content: `[System Note: Continue your previous thought naturally with 1-2 more short text bubbles as ${macros.char}. Do not repeat what you just said.]`,
    });
  } else if (history.length === 0) {
    history.push({
      role: 'user',
      content: `[System Note: ${macros.user} just opened the chat. Send a casual, natural opening text as ${macros.char}.]`,
    });
  } else if (history[history.length - 1].role === 'assistant') {
    if (unseenUserMessages && unseenUserMessages.length > 0) {
      const joined = unseenUserMessages.map((m) => `"${m.content}"`).join(' / ');
      history.push({
        role: 'user',
        content: `[System Note: While you were sending your previous texts above, ${macros.user} sent: ${joined}. Respond directly to what ${macros.user} just said as ${macros.char}.]`,
      });
    } else {
      // When nudging AI to follow up in a group or manual trigger after its own message
      history.push({
        role: 'user',
        content: `[System Note: Continue the conversation naturally as ${macros.char} with 1-2 short text bubbles.]`,
      });
    }
  }

  // Strict Recency Hint Budget (max 2 concise hints per turn so quantized models stay focused!)
  if (mode === 'normal' && history.length > 0) {
    const recentText = recent
      .slice(-2)
      .map((m) => m.content)
      .join(' ');
    const lastNonSystem = recent[recent.length - 1];
    const selectedHints: string[] = [];

    // Explicit user steering controls (Author's Note & Local Addon) always take priority
    const steeringParts: string[] = [];
    if (chat.authorNote?.trim()) {
      steeringParts.push(`Author's Note: ${replaceMacros(chat.authorNote, macros).trim()}`);
    }
    if (localAddon) {
      steeringParts.push(
        prompts.customModeHint?.trim()
          ? replaceMacros(prompts.customModeHint, macros).trim()
          : localAddon.recencyHint,
      );
    }
    if (steeringParts.length > 0) {
      selectedHints.push(steeringParts.join(' '));
    }

    // Slot 1: Single Continuity Anchor (only if another chat of THIS character had activity in last 20m)
    if (behavior.crossChatAwarenessEnabled && selectedHints.length < 2) {
      const recentOther = allChats
        .filter(
          (c) =>
            c.id !== chat.id &&
            (c.memberIds.includes(character.id) ||
              (c.type === 'scene' && c.messages.some((m) => m.senderId === character.id))) &&
            c.messages.some((m) => m.senderId !== 'system') &&
            Date.now() - c.lastActivityAt < 20 * 60_000,
        )
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];
      if (recentOther) {
        const whereLabel =
          recentOther.type === 'dm'
            ? `your DM with ${macros.user}`
            : recentOther.type === 'char_dm'
              ? `your private DM "${recentOther.title}"`
              : recentOther.type === 'scene'
                ? `in-person at ${recentOther.title}`
                : `group "${recentOther.title}"`;
        const otherTail = recentOther.messages
          .filter((m) => m.senderId !== 'system')
          .slice(-3)
          .map((m) => `${m.senderId === 'user' ? macros.user : m.senderName}: ${m.content.slice(0, 130)}`)
          .join(' | ');
        if (otherTail) {
          selectedHints.push(
            `Continuity (${whereLabel}): ${otherTail}. Stay 100% consistent with this.`,
          );
        }
      }
    }

    // Slot 2: At most ONE contextual hint by strict priority (never stack 5+ competing reminders)
    if (selectedHints.length < 2) {
      if (isScene && allowGroupSkip && allMembers.length > 1 && !isDirectlyAddressed(lastNonSystem, character)) {
        selectedHints.push(
          `Someone else just acted in ${macros.chat_title}. React naturally if ${macros.char} would chime in; otherwise reply ONLY [[SKIP]].`,
        );
      } else if (isCharDm && allowGroupSkip && otherCharInDm) {
        selectedHints.push(
          `If this private DM with ${otherCharInDm.name} has naturally wrapped up, reply ONLY [[SKIP]].`,
        );
      } else if (
        isGroup &&
        allowGroupSkip &&
        allMembers.length > 1 &&
        !isDirectlyAddressed(lastNonSystem, character) &&
        !isGroupTopicHot(lastNonSystem, allMembers).hot
      ) {
        selectedHints.push(
          `You weren't tagged in the last message. Stay in the flow: if ${macros.char} has any natural reaction, tease, or comment, send 1-2 short bubbles. Only reply ONLY [[SKIP]] if ${macros.char} truly has nothing to add.`,
        );
      } else if (
        !isScene &&
        behavior.richMediaEnabled &&
        stickers.length > 0 &&
        (lastNonSystem?.kind === 'sticker' || /\b(sticker|figurinha)\b|表情包|贴纸/i.test(recentText))
      ) {
        selectedHints.push(
          `To send a sticker image (not emojis), append [[STICKER: exact_name]] matching YOUR mood (don't copy the last sticker). Available: ${macros.available_stickers}.`,
        );
      } else if (
        !isScene &&
        behavior.richMediaEnabled &&
        /\b(voice\s*(?:message|note|memo|clip)?|audio|record\s+your\s+voice|áudio|manda\s+audio)\b|语音|发语音/i.test(
          recentText,
        )
      ) {
        selectedHints.push(
          `To send a playable voice note, wrap spoken words in [[VOICE: what you say out loud]] (no *actions*).`,
        );
      } else if (!isScene) {
        const recentHasStageDirection = recent
          .slice(-2)
          .some((m) =>
            /(?:\*|\()(?:[^*\n()]*\b(?:sighs?|smiles?|grins?|laughs?|chuckles?|blushes?|pouts?|nods?|shrugs?|stares?|looks?|walks?|leans?|crosses?|softly|quietly|gently|shyly|phone|screen)\b[^*\n()]*)(?:\*|\))/i.test(
              m.content,
            ),
          );
        if (recentHasStageDirection) {
          selectedHints.push(
            `Phone texting ONLY — do NOT write *asterisk* or (parenthetical) stage directions. Send only typed message words.`,
          );
        }
      }
    }

    if (selectedHints.length > 0) {
      history.push({
        role: 'user',
        content: `[System Hint: ${selectedHints.slice(0, 2).join(' ')}]`,
      });
    }
  }

  return normalizeAlternatingMessages([{ role: 'system', content: systemContent }, ...history]);
}

function matchesNameInText(text: string, name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  if (/[^\x00-\x7F]/.test(clean)) {
    return text.toLowerCase().includes(clean.toLowerCase());
  }
  return new RegExp(`\\b${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
}

function isDirectlyAddressed(msg: ChatMessage | undefined, char: CharacterCard): boolean {
  if (!msg) return true;
  const lower = msg.content.toLowerCase();
  if (/(?:^|\s)@all\b|@所有人/i.test(msg.content)) return true;
  const nameLower = char.name.toLowerCase();
  const aliasLower = (char.alias || '').toLowerCase();
  return (
    lower.includes(`@${nameLower}`) ||
    (aliasLower.length > 0 && lower.includes(`@${aliasLower}`)) ||
    matchesNameInText(msg.content, char.name)
  );
}

/**
 * Picks which group members should respond in sequence for a live group burst.
 * Prioritizes @mentioned or quoted members, without forcing uninvolved members to speak.
 */
export function pickGroupSpeakerQueue(params: {
  chat: ChatSession;
  members: CharacterCard[];
  maxTurns: number;
  lastMessage?: ChatMessage;
  lively?: boolean;
}): CharacterCard[] {
  const { chat, members, maxTurns, lastMessage, lively } = params;
  if (members.length === 0) return [];
  const limit = Math.max(1, Math.min(maxTurns, 6));

  const mentioned: CharacterCard[] = [];
  if (lastMessage) {
    const lower = lastMessage.content.toLowerCase();
    // @All mentions every member in the group
    if (/(?:^|\s)@all\b/i.test(lastMessage.content)) {
      for (const m of members) {
        if (m.id !== lastMessage.senderId) {
          mentioned.push(m);
        }
      }
    }
    for (const m of members) {
      const nameLower = m.name.toLowerCase();
      const aliasLower = (m.alias || '').toLowerCase();
      if (
        lower.includes(`@${nameLower}`) ||
        (aliasLower && lower.includes(`@${aliasLower}`)) ||
        matchesNameInText(lastMessage.content, m.name)
      ) {
        if (m.id !== lastMessage.senderId && !mentioned.some((x) => x.id === m.id)) {
          mentioned.push(m);
        }
      }
    }

    if (lastMessage.replyToId) {
      const quoted = chat.messages.find((msg) => msg.id === lastMessage.replyToId);
      if (quoted) {
        const quotedChar = members.find((m) => m.id === quoted.senderId);
        if (quotedChar && !mentioned.some((x) => x.id === quotedChar.id)) {
          mentioned.unshift(quotedChar);
        }
      }
    }
  }

  const queue: CharacterCard[] = [...mentioned];
  const lastSenderId = lastMessage?.senderId;

  // If specific member(s) were directly addressed, prioritize them + optional organic bystander
  let targetCount: number;
  if (mentioned.length > 0) {
    const bystanderChance = lively ? 0.7 : 0.45;
    const extra = Math.random() < bystanderChance ? 1 : 0;
    targetCount = Math.min(limit, mentioned.length + extra);
  } else if (lively) {
    targetCount = Math.min(limit, Math.max(3, limit - (Math.random() < 0.3 ? 1 : 0)));
  } else {
    // Open message to the group: lively 2-3 respondents (capped by group size & limit)
    const openCount = members.length >= 3 && Math.random() < 0.45 ? 3 : 2;
    targetCount = Math.min(limit, Math.min(members.length, openCount));
  }

  // Fill remaining slots allowing back-and-forth ping-pong while never picking the same speaker twice in a row
  let safety = 0;
  while (queue.length < targetCount && safety < 20) {
    safety++;
    const prevId = queue.length > 0 ? queue[queue.length - 1].id : lastSenderId;
    const candidates = members.filter((m) => m.id !== prevId);
    if (candidates.length === 0) {
      if (queue.length === 0) queue.push(members[0]);
      break;
    }
    // Prefer members who have spoken fewer times in this burst
    const counts = new Map<string, number>();
    for (const q of queue) counts.set(q.id, (counts.get(q.id) || 0) + 1);
    const minCount = Math.min(...candidates.map((c) => counts.get(c.id) || 0));
    const leastSpoken = candidates.filter((c) => (counts.get(c.id) || 0) === minCount);
    const pick = leastSpoken[Math.floor(Math.random() * leastSpoken.length)];
    queue.push(pick);
  }

  if (queue.length === 0) {
    const fallback = members.find((m) => m.id !== lastSenderId) || members[0];
    queue.push(fallback);
  }

  return queue.slice(0, limit);
}

/**
 * Lightweight pre-filter deciding whether the Unified Post-Turn Action Router should run
 * (avoids wasting an extra LLM call on ordinary chatter while catching any cross-chat/world intent).
 */
export function shouldRunActionRouter(params: {
  chatType: 'dm' | 'group' | 'char_dm' | 'scene';
  userText: string;
  aiText: string;
  otherCharacterNames: string[];
  sceneNames: string[];
  allowAiSideDm: boolean;
  allowAiCreateGroup: boolean;
}): boolean {
  const {
    chatType,
    userText,
    aiText,
    otherCharacterNames,
    sceneNames,
    allowAiSideDm,
    allowAiCreateGroup,
  } = params;
  if (chatType === 'char_dm') return false;
  const combined = `${userText}\n${aiText}`;

  const hasGroupCue =
    allowAiCreateGroup &&
    /\b(group|grupo|gc|add|invite|kick|remove|adiciona|coloca|tira|expulsa)\b|群聊|拉群|建群/i.test(
      combined,
    );
  const hasDmCue =
    (allowAiSideDm || allowAiCreateGroup) &&
    /\b(dm|pm|pv|private|privately|text me|message me|in private|no privado|hits?\s+send|taps?\s+send|phone\s+in\s+hand|stop\s+texting|dump|break\s+up)\b|→|->|私聊|私信/i.test(
      combined,
    );
  const hasVisitCue =
    chatType !== 'scene' &&
    (/\b(office|escrit[oó]rio|in person|pessoalmente|come over|drop by|stop by|on my way|be right there|walking into|hurries into)\b|办公室|过来找我/i.test(
      combined,
    ) ||
      sceneNames.some((s) => s.trim().length >= 3 && matchesNameInText(combined, s)));
  const mentionsOtherCharWithVerb =
    allowAiCreateGroup &&
    otherCharacterNames.some((n) => {
      const tok = n.trim().split(/\s+/)[0];
      return tok && tok.length >= 3 && matchesNameInText(combined, tok);
    }) &&
    /\b(tell|ask|text|message|send|call|invite|dump|fala|pede|manda|chama|avisa)\b/i.test(combined);

  return hasGroupCue || hasDmCue || hasVisitCue || mentionsOtherCharWithVerb;
}

/**
 * Single Unified Post-Turn Action Router (temp 0.15):
 * Evaluates the recent exchange and chooses at most ONE clean cross-chat/world action (or [[NONE]])
 * without competing regexes stealing each other's turns.
 */
export function buildUnifiedActionRouterMessages(params: {
  chatType: 'dm' | 'group' | 'char_dm' | 'scene';
  currentTitle: string;
  character: CharacterCard;
  persona: UserPersona;
  recentMessages: ChatMessage[];
  existingGroupsText: string;
  availableContactsText: string;
  availableScenesText: string;
  alreadyInSceneTitle?: string;
  allowAiSideDm: boolean;
  allowAiCreateGroup: boolean;
}): OpenAIMessage[] {
  const {
    chatType,
    currentTitle,
    character,
    persona,
    recentMessages,
    existingGroupsText,
    availableContactsText,
    availableScenesText,
    alreadyInSceneTitle,
    allowAiSideDm,
    allowAiCreateGroup,
  } = params;
  const userName = persona.name.trim() || 'You';
  const snippet = recentMessages
    .filter((m) => m.senderId !== 'system')
    .slice(-5)
    .map((m) => `${m.senderId === 'user' ? userName : m.senderName}: ${m.content.slice(0, 220)}`)
    .join('\n');

  const allowedTags: string[] = [];
  if (allowAiCreateGroup && availableContactsText) {
    allowedTags.push(
      `- [[DM_CHAR: Exact Contact Name | short in-character private message]] — ONLY if ${character.name} just texted/DM'd ANOTHER character (NOT ${userName})`,
    );
  }
  if (allowAiSideDm && (chatType === 'group' || chatType === 'scene')) {
    allowedTags.push(
      `- [[SEND_DM: short private message to ${userName}]] — ONLY if ${character.name} just sent a private DM to ${userName}`,
    );
  }
  if (allowAiCreateGroup && existingGroupsText) {
    allowedTags.push(
      `- [[SEND_GROUP: Exact Group Name | short group message]] — ONLY if ${character.name} just posted in an existing group`,
    );
    allowedTags.push(
      `- [[ADD_MEMBER: Exact Group Name | Exact Contact Name]] or [[REMOVE_MEMBER: Exact Group Name | Exact Contact Name]] — ONLY if ${character.name} just added/removed someone from a group`,
    );
  }
  if (allowAiCreateGroup && availableContactsText) {
    allowedTags.push(
      `- [[CREATE_GROUP: New Group Name | Contact1, Contact2 | opening message]] — ONLY if ${character.name} just created a brand-new group that doesn't exist yet`,
    );
  }
  if (chatType !== 'scene' && !alreadyInSceneTitle) {
    allowedTags.push(
      `- [[VISIT: Exact Location Name | brief physical entrance action & opening line]] — ONLY if ${character.name} just agreed to physically walk over to meet ${userName} in person right now`,
    );
  }

  return [
    {
      role: 'system',
      content:
        'You are a strict, conservative action router for a phone + real-world RP app. Output ONLY ONE tag from the allowed list below, or [[NONE]] if no cross-chat/world action actually happened. Never explain.',
    },
    {
      role: 'user',
      content: `Current chat: ${chatType === 'dm' ? `Private DM with ${userName}` : chatType === 'scene' ? `In-Person Scene "${currentTitle}"` : `Group "${currentTitle}"`}
Character who just spoke: ${character.name}${alreadyInSceneTitle ? `\nNote: ${character.name} is ALREADY physically in "${alreadyInSceneTitle}".` : ''}
Other contacts: ${availableContactsText || '(None)'}
Existing groups: ${existingGroupsText || '(None)'}
In-person locations: ${availableScenesText || 'Office'}

Recent messages:
${snippet}

Allowed actions (pick at most ONE, or output [[NONE]] if ${character.name} only chatted normally without triggering another chat/location):
${allowedTags.join('\n')}
- [[NONE]]`,
    },
  ];
}

export function buildMoodStatusMessages(params: {
  character: CharacterCard;
  persona: UserPersona;
  recentMessages: ChatMessage[];
}): OpenAIMessage[] {
  const { character, persona, recentMessages } = params;
  const userName = persona.name.trim() || 'You';
  const snippet = recentMessages
    .slice(-6)
    .map((m) => `${m.senderId === 'user' ? userName : m.senderName}: ${m.content}`)
    .join('\n');

  const curScore = typeof character.relationshipScore === 'number' ? character.relationshipScore : 50;
  const curLabel = character.relationshipLabel?.trim() || 'Acquaintance';

  return [
    {
      role: 'system',
      content:
        'You track a character\'s live phone status, emotional mood, and relationship affinity with the user. Output ONLY three tags: [[MOOD: one_word]] [[STATUS: 2-4 words]] [[REL: delta | Short Label]]. Nothing else.',
    },
    {
      role: 'user',
      content: `Current local time: ${getCurrentTimeContext()}\nCharacter: ${character.name}\nPrevious mood: ${character.mood || 'none'}\nPrevious status: ${character.statusText || 'Online'}\nCurrent relationship with ${userName}: ${curLabel} (${curScore}/100)\n\nRecent messages:\n${snippet}\n\nOutput ONLY the updated mood (1 word), short activity status (2-4 words), and subtle affinity change (-3 to +3, or 0 if unchanged) + 1-2 word relationship label (e.g. Stranger, Acquaintance, Friendly, Close Friend, Trusting, Flirty, Devoted, Annoyed, Rival):\n[[MOOD: ...]] [[STATUS: ...]] [[REL: +0 | ...]]`,
    },
  ];
}

export function buildMomentPostMessages(params: {
  character: CharacterCard;
  persona: UserPersona;
  allChats: ChatSession[];
  kind: 'moment' | 'diary';
}): OpenAIMessage[] {
  const { character, persona, allChats, kind } = params;
  const userName = persona.name.trim() || 'You';

  const recentContext = allChats
    .filter(
      (c) =>
        (c.memberIds.includes(character.id) ||
          (c.type === 'scene' && c.messages.some((m) => m.senderId === character.id))) &&
        (c.messages.length > 0 || Boolean(c.chatMemory?.trim())),
    )
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    .slice(0, 3)
    .map((c) => {
      const label =
        c.type === 'dm'
          ? `DM with ${userName}`
          : c.type === 'scene'
            ? `In-Person at ${c.title}`
            : `Group "${c.title}"`;
      const mem = c.chatMemory?.trim() ? `Memory: ${c.chatMemory.trim().slice(0, 350)}\n` : '';
      const tail = c.messages
        .filter((m) => m.senderId !== 'system')
        .slice(-5)
        .map((m) => `${m.senderId === 'user' ? userName : m.senderName}: ${m.content}`)
        .join('\n');
      return `[${label}]\n${mem}${tail}`;
    })
    .join('\n\n');

  const isDiary = kind === 'diary';
  return [
    {
      role: 'system',
      content: isDiary
        ? `You are ${character.name} writing a private first-person diary entry (3-5 natural sentences) reflecting honestly on your recent day, feelings, and interactions with ${userName} or friends. Stay 100% in character. Output ONLY the diary text — no title, no date header, no prefix.`
        : `You are ${character.name} posting a short WeChat Moments status update (1-3 punchy sentences, optional 1-2 emojis) for your friends/contacts to see. You may optionally append [[PHOTO: brief description of a photo you snapped]] at the very end if it fits. Stay 100% in character. Output ONLY the post text (and optional [[PHOTO:...]] tag).`,
    },
    {
      role: 'user',
      content: `Current local time: ${getCurrentTimeContext()}\nCharacter: ${character.name}\nPersonality: ${character.personality || character.description.slice(0, 450)}\nMood: ${character.mood || 'neutral'}\nRelationship with ${userName}: ${character.relationshipLabel || 'Acquaintance'} (${character.relationshipScore ?? 50}/100)\n\nRecent events & chats:\n${recentContext || '(A quiet day so far)'}\n\nWrite ${character.name}'s ${isDiary ? 'private diary reflection' : 'WeChat Moment post'} right now:`,
    },
  ];
}

export function buildMomentCommentMessages(params: {
  character: CharacterCard;
  persona: UserPersona;
  post: { authorName: string; content: string; photoCaption?: string; comments: { authorName: string; content: string }[] };
}): OpenAIMessage[] {
  const { character, persona, post } = params;
  const userName = persona.name.trim() || 'You';
  const thread = post.comments
    .slice(-6)
    .map((c) => `${c.authorName}: ${c.content}`)
    .join('\n');

  return [
    {
      role: 'system',
      content: `You are ${character.name} leaving a short, natural WeChat Moments comment (1 short sentence, casual & in-character). Do NOT prefix with your name.`,
    },
    {
      role: 'user',
      content: `Character: ${character.name} (${character.personality || character.description.slice(0, 300)})\nUser: ${userName}\n\nMoment by ${post.authorName}:\n"${post.content}"${post.photoCaption ? `\n[Attached Photo: ${post.photoCaption}]` : ''}\n${thread ? `\nComments so far:\n${thread}` : ''}\n\nWrite ${character.name}'s brief reply comment:`,
    },
  ];
}

export function buildMemorySummaryMessages(params: {
  chat: ChatSession;
  members: CharacterCard[];
  persona: UserPersona;
  prompts: PromptTemplates;
  messagesToSummarize: ChatMessage[];
}): OpenAIMessage[] {
  const { chat, members, persona, prompts, messagesToSummarize } = params;
  const userName = persona.name.trim() || 'You';
  const memberNames = members.map((m) => m.name).join(', ') || chat.title || 'Character';

  const transcript = messagesToSummarize
    .map((m) => {
      const who = m.senderId === 'user' ? userName : m.senderName;
      return `${who}: ${m.content}`;
    })
    .join('\n');

  const vars: Record<string, string> = {
    user: userName,
    char: members[0]?.name || chat.title || 'Character',
    members: memberNames,
    chat_title: chat.title || memberNames,
    chat_memory: chat.chatMemory?.trim() || '(Empty — this is the first summary)',
    messages_to_summarize: transcript,
  };

  const promptText = replaceMacros(prompts.memorySummaryPrompt, vars).trim();

  return [
    {
      role: 'system',
      content: 'You are a precise memory archivist. Follow the instructions and output only the updated bullet-point memory.',
    },
    {
      role: 'user',
      content: promptText,
    },
  ];
}

/**
 * Detects whether the latest message in a group chat leaves the topic actively open
 * (e.g. a direct question, @mention, argument, or suspense) vs. naturally wrapped up.
 */
export function isGroupTopicHot(
  lastMsg: ChatMessage,
  members: CharacterCard[],
): { hot: boolean; targetMember?: CharacterCard } {
  const text = lastMsg.content.trim();
  if (!text) return { hot: false };

  // Clear natural closings -> let the topic rest
  if (
    /^(ok|okay|k|fine|alright|whatever|fair enough|true|lol|lmao|haha+|sigh|deal|bet|goodnight|bye|see ya)[\s.!~]*$/i.test(
      text,
    )
  ) {
    return { hot: false };
  }

  const others = members.filter((m) => m.id !== lastMsg.senderId);
  const lower = text.toLowerCase();

  // Direct @mention or addressing another member by name -> very hot!
  const addressed = others.find(
    (m) =>
      lower.includes(`@${m.name.toLowerCase()}`) ||
      new RegExp(`\\b${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text),
  );
  if (addressed) {
    return { hot: true, targetMember: addressed };
  }

  // Open question or excited/argumentative hook
  if (
    text.includes('?') ||
    /!{2,}|—$|wait\b|hold on\b|no way\b|explain\b|seriously\b|what do you mean/i.test(text)
  ) {
    return { hot: true };
  }

  return { hot: false };
}

export function computeBubbleTypingDelay(
  text: string,
  minMs: number,
  maxMs: number,
  realistic: boolean,
): number {
  if (!realistic) return 220;
  const charFactor = Math.min(1, text.length / 90);
  const base = minMs + (maxMs - minMs) * charFactor;
  const jitter = (Math.random() - 0.5) * 350;
  return Math.max(300, Math.round(base + jitter));
}
