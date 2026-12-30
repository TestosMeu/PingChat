import type {
  BehaviorSettings,
  CharacterCard,
  ChatMessage,
  ChatSession,
  LoreEntry,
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
  maxMessagesPerChat: number;
  userName: string;
}): string {
  const { currentChat, character, allChats, maxMessagesPerChat, userName } = params;
  const isSceneTarget = currentChat.type === 'scene';
  const limit = Math.max(2, Math.min(20, isSceneTarget ? Math.max(14, maxMessagesPerChat) : maxMessagesPerChat));
  const maxChats = isSceneTarget ? 4 : 3;
  const maxMemChars = isSceneTarget ? 1200 : 650;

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

  if (related.length === 0) return '(No recent activity in your other chats)';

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

    // Carry over consolidated long-term memory from the related chat (crucial for long group chats -> DM / Office!)
    if (c.chatMemory?.trim()) {
      const memChars = Array.from(c.chatMemory.trim());
      const memSnippet =
        memChars.length > maxMemChars
          ? `${memChars.slice(0, maxMemChars).join('')}...`
          : c.chatMemory.trim();
      sections.push(`  Memory Summary:\n  ${memSnippet.replace(/\n/g, '\n  ')}`);
    }

    const recent = c.messages.slice(-limit);
    if (recent.length > 0) {
      const lines = recent.map((m) => {
        const who = m.senderId === 'user' ? userName : m.senderName;
        return `  ${who}: ${m.content}`;
      });
      sections.push(`  Recent Messages:\n${lines.join('\n')}`);
    }

    blocks.push(sections.join('\n'));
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

  // Always inject real-world clock & live character state for grounded time-of-day awareness
  const liveStateLines = [`Current local time: ${macros.current_time}`];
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

  // Recency nudge for local quantized models (e.g. IQ2_M)
  if (mode === 'normal' && history.length > 0) {
    const recentText = recent
      .slice(-2)
      .map((m) => m.content)
      .join(' ');
    const hints: string[] = [];

    if (isScene) {
      if (recent.length <= 8 && behavior.crossChatAwarenessEnabled) {
        // Put the last 4 messages of the character's most recent phone chat right in recency window
        // so quantized models never lose phone -> Office continuity behind long character cards
        const latestPhoneChat = allChats
          .filter(
            (c) =>
              c.type !== 'scene' &&
              c.memberIds.includes(character.id) &&
              c.messages.length > 0,
          )
          .sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0];
        if (latestPhoneChat) {
          const phoneTail = latestPhoneChat.messages
            .filter((m) => m.senderId !== 'system')
            .slice(-4)
            .map((m) => `${m.senderId === 'user' ? macros.user : m.senderName}: ${m.content}`)
            .join(' | ');
          if (phoneTail) {
            hints.push(
              `Recent Phone Continuity (${latestPhoneChat.type === 'dm' ? 'your DM with ' + macros.user : 'group "' + latestPhoneChat.title + '"'} right before this scene): ${phoneTail}. Remember this exact context in ${macros.chat_title}!`,
            );
          }
        }
      }
      if (
        behavior.allowAiCreateGroup &&
        /\b(group|grupo|gc|dm|pm|text|message|phone|celular|manda|envia|avisa|chama)\b/i.test(
          recentText,
        )
      ) {
        hints.push(
          `Phone Bridge Reminder: If ${macros.char} sends a message on their phone right now, you MUST append [[SEND_GROUP: Exact Group Name | msg]], [[DM_CHAR: ContactName | msg]], [[SEND_DM: msg]], or [[CREATE_GROUP: Group Name | Contact1, Contact2 | first msg]] at the end. Existing groups: ${macros.existing_groups}. Contacts: ${macros.available_contacts}.`,
        );
      }
      if (allowGroupSkip && allMembers.length > 1 && !isDirectlyAddressed(recent[recent.length - 1], character)) {
        hints.push(
          `Someone else just spoke/acted in the room. React naturally in person if ${macros.char} would chime in; otherwise reply ONLY [[SKIP]] to stay quiet for a moment.`,
        );
      }
      if (localAddon) {
        const customHint = prompts.customModeHint?.trim()
          ? replaceMacros(prompts.customModeHint, macros).trim()
          : localAddon.recencyHint;
        hints.push(customHint);
      }
      if (chat.authorNote?.trim()) {
        hints.push(`[Author's Note — Scene/Tone Direction: ${replaceMacros(chat.authorNote, macros).trim()}]`);
      }
      if (hints.length > 0) {
        history.push({
          role: 'user',
          content: `[System Hint: ${hints.join(' ')}]`,
        });
      }
      return normalizeAlternatingMessages([{ role: 'system', content: systemContent }, ...history]);
    }

    if (
      isGroup &&
      (behavior.allowAiSideDm || behavior.allowAiCreateGroup) &&
      /\b(dm|pm|pv|private|privately|text me|message me|in private|no privado|chama no privado)\b|私聊|私信/i.test(
        recentText,
      )
    ) {
      // Check if another character (besides self) is mentioned as the DM target
      const dmTargetChars = allCharacters.filter((c) => {
        if (c.id === character.id) return false;
        const tokens = [
          c.name,
          ...c.name.split(/\s+/),
          c.alias || '',
          ...(c.alias || '').split(/\s+/),
        ]
          .map((t) => t.replace(/[^\w\u00C0-\u024F]/g, '').trim())
          .filter((t) => t.length >= 3);
        return tokens.some((t) =>
          new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(recentText),
        );
      });
      const asksToDmUser =
        /\b(dm\s+me|pm\s+me|text\s+me|message\s+me|me\s+chama\s+no\s+privado|manda\s+(?:dm|no\s+privado)\s+pra\s+mim)\b/i.test(
          recentText,
        );

      if (dmTargetChars.length > 0 && !asksToDmUser && behavior.allowAiCreateGroup) {
        const targetNames = dmTargetChars.map((c) => c.name).join(', ');
        hints.push(
          `Reminder: To send a private 1-on-1 DM to another character (${targetNames}), append [[DM_CHAR: ExactName | your private message]] at the end of your reply. (Use [[SEND_DM: ...]] ONLY when DMing ${macros.user}, NOT another character.)`,
        );
      } else if (behavior.allowAiSideDm) {
        hints.push(
          `Reminder: To send a private DM to ${macros.user}, append [[SEND_DM: your private message]] at the end. To DM another character privately instead, use [[DM_CHAR: ContactName | your private message]].`,
        );
      }
    }

    if (
      !isGroup &&
      macros.existing_groups &&
      macros.existing_groups !== '(None yet)' &&
      /\b(group|grupo|gc)\b|群聊|群里|发群/i.test(recentText)
    ) {
      hints.push(
        `Reminder: Merely saying "done" or "*typing*" here in the DM will NOT send anything to the group. To actually post a message in an existing group right now, you MUST append [[SEND_GROUP: Exact Group Name | your actual message]] at the very end of your reply. Your existing groups: ${macros.existing_groups}.`,
      );
    }

    const explicitCreateGroup =
      behavior.allowAiCreateGroup &&
      allCharacters.length > 1 &&
      /\b(create|make|start|open|cria|criar|faz|fazer)\s+(a\s+|um\s+)?(new\s+|novo\s+)?group|拉群|建群|建个群/i.test(
        recentText,
      );

    if (explicitCreateGroup) {
      hints.push(
        `Reminder: To actually create a brand-new group chat in the app, you MUST append [[CREATE_GROUP: Group Name | Contact1, Contact2 | Optional first message]] at the very end of your reply. ONLY list contacts who belong in the group RIGHT NOW — strictly exclude anyone marked as "without X", "except X", "don't add X", "add X later", or the target of a surprise. Available contacts: ${macros.available_contacts}.`,
      );
    } else if (
      !isGroup &&
      behavior.allowAiCreateGroup &&
      allCharacters.length > 1 &&
      /\b(ask|tell|talk|text|message|help|call|invite|bring|check with|meet|together|with|pede|pedir|fala|chama|avisa|ajuda)\b/i.test(
        recentText,
      )
    ) {
      // Detect if the user mentioned other contacts in a DM (e.g. "ask Urara to help you, Shinji too")
      // so the character knows they can organically pull them into a group chat right now!
      const mentionedOthers = allCharacters.filter((c) => {
        if (c.id === character.id) return false;
        const tokens = [
          c.name,
          ...c.name.split(/\s+/),
          c.alias || '',
          ...(c.alias || '').split(/\s+/),
        ]
          .map((t) => t.replace(/[^\w\u00C0-\u024F]/g, '').trim())
          .filter((t) => t.length >= 3);
        return tokens.some((t) =>
          new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(recentText),
        );
      });
      if (mentionedOthers.length > 0) {
        const names = mentionedOthers.map((c) => c.name).join(', ');
        const firstTarget = mentionedOthers[0].name;
        hints.push(
          `Optional: To reach out to ${names} right now, you can either DM one of them privately 1-on-1 (without ${macros.user}) using [[DM_CHAR: ${firstTarget} | Your private message]] OR start a group chat with them and ${macros.user} using [[CREATE_GROUP: Short Group Name | ${names} | Your opening message]] (or [[SEND_GROUP: Existing Group Name | message]] if a group already exists).`,
        );
      }
    }

    if (
      behavior.allowAiCreateGroup &&
      /\b(office|come over|drop by|stop by|visit|in person|knock on|head over|swing by|see you in person|escrit[oó]rio|vem aqui|passa aqui|pessoalmente)\b|办公室|过来找我|来我这|面对面/i.test(
        recentText,
      )
    ) {
      const sceneNames = allChats
        .filter((c) => c.type === 'scene')
        .map((c) => c.title)
        .join(', ');
      hints.push(
        `IMPORTANT: You are STILL texting on your phone here — do NOT narrate physically entering the room in this phone chat! Reply with a short phone text (like "on my way!" or "be right there") and append [[VISIT: ${sceneNames.split(',')[0]?.trim() || 'Office'} | *your physical entrance action and opening line inside the room*]] at the very end so the scene moves to ${sceneNames.split(',')[0]?.trim() || 'Office'} (available locations: ${sceneNames || 'Office'}).`,
      );
    }

    if (
      behavior.allowAiCreateGroup &&
      allCharacters.length > 1 &&
      /\b(add|invite|put|bring|kick|remove|adiciona|adicionar|coloca|colocar|bota|botar|tira|tirar|remove|remover|expulsa)\b/i.test(
        recentText,
      )
    ) {
      if (isGroup) {
        const nonMembers = allCharacters
          .filter((c) => !chat.memberIds.includes(c.id))
          .map((c) => c.name)
          .join(', ');
        if (nonMembers) {
          hints.push(
            `Reminder: To actually add someone to THIS group right now, append [[ADD_MEMBER: ContactName]] at the end (contacts not yet in this group: ${nonMembers}). To remove someone from this group, append [[REMOVE_MEMBER: ContactName]].`,
          );
        } else {
          hints.push(
            `Reminder: To remove someone from THIS group right now, append [[REMOVE_MEMBER: ContactName]] at the end.`,
          );
        }
      } else if (macros.existing_groups && macros.existing_groups !== '(None yet)') {
        hints.push(
          `Reminder: To add or remove someone in an existing group, append [[ADD_MEMBER: Exact Group Name | ContactName]] or [[REMOVE_MEMBER: Exact Group Name | ContactName]] at the end. Existing groups: ${macros.existing_groups}. Contacts: ${macros.available_contacts}.`,
        );
      }
    }

    if (
      behavior.richMediaEnabled &&
      /\b(voice\s*(?:message|note|memo|clip)?|audio|record\s+your\s+voice|áudio|manda\s+audio|manda\s+um\s+audio)\b|语音|发语音/i.test(
        recentText,
      )
    ) {
      hints.push(
        `Reminder: To send an actual playable voice message, wrap your spoken words in [[VOICE: what you say out loud]] (keep it natural spoken dialogue without *actions*).`,
      );
    }

    // Periodic / contextual recency nudges so quantized models actually use [[REACT]], [[MOOD]], and [[STATUS]]
    const lastNonSystem = recent[recent.length - 1];
    if (
      behavior.aiEmojiReactionsEnabled &&
      lastNonSystem &&
      lastNonSystem.senderId === 'user' &&
      (lastNonSystem.kind === 'photo' ||
        lastNonSystem.kind === 'sticker' ||
        /[\u{1F300}-\u{1FAFF}!?]|\b(lol|lmao|haha|omg|wait|wtf)\b/iu.test(lastNonSystem.content) ||
        recent.length % 3 === 0)
    ) {
      hints.push(
        `Optional: If you want to put an emoji reaction on ${macros.user}'s message, append [[REACT: emoji]] (e.g. [[REACT: 😂]] or [[REACT: ❤️]]) at the end.`,
      );
    }

    if (
      behavior.dynamicStatusEnabled &&
      (!character.mood?.trim() || !character.statusText?.trim() || recent.length % 5 === 0)
    ) {
      hints.push(
        `Optional: Update your live mood/status by appending [[MOOD: one_word]] and [[STATUS: 2-4 words]] at the very end if your vibe or activity changed.`,
      );
    }

    if (
      isGroup &&
      allMembers.length > 1 &&
      recent.length % 2 === 0
    ) {
      const mentionList = [
        ...allMembers.filter((m) => m.id !== character.id).map((m) => `@${m.name}`),
        `@${macros.user}`,
      ].join(', ');
      hints.push(
        `In this group chat, when directly addressing someone (${mentionList}), tag them naturally with @ (e.g. "@Name wait what??").`,
      );
    }

    if (
      behavior.richMediaEnabled &&
      stickers.length > 0 &&
      (lastNonSystem?.kind === 'sticker' || /\b(sticker|figurinha)\b|表情包|贴纸/i.test(recentText))
    ) {
      hints.push(
        `Reminder: Plain emojis and "[Sticker sent]" text are NOT stickers. To actually send a sticker image, append [[STICKER: exact_name]] at the end of your reply. Pick the one that best fits YOUR own mood and personality — do NOT just copy the exact same sticker someone else just sent. Available stickers: ${macros.available_stickers}.`,
      );
    } else if (
      behavior.richMediaEnabled &&
      stickers.length > 0 &&
      recent.length % 4 === 0
    ) {
      hints.push(
        `Optional: You can send a sticker matching your current reaction by appending [[STICKER: exact_name]] at the end (avoid repeating a sticker someone already just used). Available: ${macros.available_stickers}.`,
      );
    }

    if (isCharDm && allowGroupSkip && otherCharInDm) {
      hints.push(
        `If this private conversation with ${otherCharInDm.name} has naturally reached a good stopping point or needs no further reply, reply ONLY [[SKIP]] to end the exchange cleanly.`,
      );
    }

    if (
      isGroup &&
      allowGroupSkip &&
      allMembers.length > 1 &&
      !isDirectlyAddressed(recent[recent.length - 1], character)
    ) {
      hints.push(
        `Someone else already replied and you weren't directly tagged. Chime in naturally if ${macros.char} has a reaction, joke, or opinion on this; if it genuinely doesn't involve ${macros.char} at all, you may reply ONLY [[SKIP]] to stay quiet.`,
      );
    }

    if (localAddon) {
      const customHint = prompts.customModeHint?.trim()
        ? replaceMacros(prompts.customModeHint, macros).trim()
        : localAddon.recencyHint;
      hints.push(customHint);
    }

    if (chat.authorNote?.trim()) {
      hints.push(`[Author's Note — Tone/Plot Direction: ${replaceMacros(chat.authorNote, macros).trim()}]`);
    }

    // Self-correct if recent assistant/chat bubbles slipped into SillyTavern *action* or (action) narration
    const recentHasStageDirection = recent
      .slice(-4)
      .some((m) =>
        /(?:\*|\()(?:[^*\n()]*\b(?:sighs?|smiles?|grins?|laughs?|chuckles?|giggles?|blushes?|pouts?|frowns?|nods?|shrugs?|stares?|looks?|glances?|walks?|runs?|sits?|stands?|leans?|crosses?|puts?|holds?|taps?|types?|clears?|yawns?|rolls?|shakes?|softly|quietly|gently|shyly|eyes?|face|hands?|arms?|head|phone|screen)\b[^*\n()]*)(?:\*|\))/i.test(
          m.content,
        ),
      );
    if (recentHasStageDirection) {
      hints.push(
        `Reminder: Real phone texting ONLY — NEVER write *asterisk* or (parenthetical) stage directions/actions (like *sighs*, (softly), (leans closer)). Type ONLY actual message words.`,
      );
    }

    // Universal Cross-Chat Continuity Recency Anchor:
    // Surface the last few messages from this character's most recently active OTHER chat
    // (DM, char_dm, Group, or Office) within the last 20 min so quantized models stay 100% consistent
    // across chats without contradicting their own recent decisions or mood!
    if (!isScene && behavior.crossChatAwarenessEnabled) {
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
            ? `your private DM with ${macros.user}`
            : recentOther.type === 'char_dm'
              ? `your private DM "${recentOther.title}"`
              : recentOther.type === 'scene'
                ? `in-person at ${recentOther.title}`
                : `group "${recentOther.title}"`;
        const otherTail = recentOther.messages
          .filter((m) => m.senderId !== 'system')
          .slice(-4)
          .map((m) => `${m.senderId === 'user' ? macros.user : m.senderName}: ${m.content.slice(0, 140)}`)
          .join(' | ');
        if (otherTail) {
          hints.push(
            `Cross-Chat Continuity (just happened in ${whereLabel}): ${otherTail}. Stay 100% emotionally and factually consistent with what you just said, felt, or decided there — do NOT contradict yourself or act as if it didn't happen.`,
          );
        }
      }
    }

    if (hints.length > 0) {
      history.push({
        role: 'user',
        content: `[System Hint: ${hints.join(' ')}]`,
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

export function detectCrossChatIntent(params: {
  isGroup: boolean;
  isScene?: boolean;
  userText: string;
  aiText: string;
  hasExistingGroups: boolean;
  allowAiSideDm: boolean;
  allowAiCreateGroup?: boolean;
  otherCharacterNames?: string[];
  sceneNames?: string[];
}): 'send_group' | 'send_dm' | 'dm_char' | 'add_member' | 'remove_member' | 'visit_scene' | null {
  const {
    isGroup,
    isScene = false,
    userText,
    aiText,
    hasExistingGroups,
    allowAiSideDm,
    allowAiCreateGroup,
    otherCharacterNames = [],
    sceneNames = [],
  } = params;
  const combined = `${userText}\n${aiText}`;

  const sceneRegex =
    sceneNames.length > 0
      ? new RegExp(
          `\\b(?:${sceneNames
            .map((s) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .filter(Boolean)
            .join('|')}|office|escrit[oó]rio|in person|pessoalmente|come over|drop by|stop by|on my way|heading over|i'?m here|walking into|hurries into)\\b`,
          'i',
        )
      : /\b(office|escrit[oó]rio|in person|pessoalmente|come over|drop by|stop by)\b/i;

  if (
    sceneRegex.test(combined) &&
    /\b(come|coming|head|heading|walk|walking|hurr(?:y|ies|ying)|visit|drop by|stop by|on my way|be right there|i'?m here|meet|vem|vindo|indo|chegando|passa)\b/i.test(
      combined,
    )
  ) {
    return 'visit_scene';
  }

  if (
    allowAiCreateGroup &&
    (isGroup || hasExistingGroups) &&
    /\b(add|added|adding|invite|invited|put|bring|adiciona|adicionar|adicionei|coloca|colocar|coloquei|bota|botar)\b[\s\S]{0,60}\b(group|grupo|gc|chat|here|in|aqui|lá|la)\b|\b(add|added|invite|adiciona|coloca|bota)\s+[A-Z]/i.test(
      combined,
    )
  ) {
    return 'add_member';
  }

  if (
    allowAiCreateGroup &&
    (isGroup || hasExistingGroups) &&
    /\b(kick|kicked|remove|removed|tira|tirar|tirei|remove|remover|removi|expulsa)\b[\s\S]{0,60}\b(group|grupo|gc|chat|here|from|aqui|daqui)\b/i.test(
      combined,
    )
  ) {
    return 'remove_member';
  }

  if (
    !isGroup &&
    hasExistingGroups &&
    /\b(send|post|tell|write|put|drop|say|manda|mandar|envia|enviar|fala|posta)\b[\s\S]{0,60}\b(group|grupo|gc)\b|\b(group|grupo|gc)\b[\s\S]{0,40}\b(send|post|sent|manda|envia)\b/i.test(
      combined,
    )
  ) {
    return 'send_group';
  }

  const mentionsDmWord =
    /\b(dm|pm|pv|private|privately|text me|message me|in private|no privado|chama no privado|dm'd|dmed)\b|私聊|私信/i.test(
      combined,
    );
  const aiPhoneSendCue =
    /\b(hits?\s+send|taps?\s+send|press(?:es)?\s+send|hit\s+send|sends?\s+(?:it|the\s+message|a\s+text|a\s+message)|texting|types?\s+out|phone\s+in\s+hand|drops?\s+(?:her|his|their)\s+phone|stop\s+texting\s+me|goodbye|we'?re\s+done|break(?:ing)?\s+up|dump(?:ing)?)\b|→|->|\*\*[^*\n]{2,30}&\s*[^*\n]{2,30}\*\*/i.test(
      combined,
    );

  if (mentionsDmWord || aiPhoneSendCue) {
    const asksToDmUser =
      /\b(dm\s+me|pm\s+me|text\s+me|message\s+me|me\s+chama\s+no\s+privado|dm'd\s+you|dmed\s+you|sent\s+you\s+a\s+dm)\b/i.test(
        combined,
      );
    const mentionsOtherChar =
      otherCharacterNames.length > 0 &&
      otherCharacterNames.some((n) => {
        const token = n.trim().split(/\s+/)[0];
        if (!token || token.length < 3) return false;
        return matchesNameInText(aiText, token) || matchesNameInText(userText, token);
      });

    if (mentionsOtherChar && !asksToDmUser && allowAiCreateGroup) {
      return 'dm_char';
    }
    if ((isGroup || isScene) && allowAiSideDm && mentionsDmWord) {
      return 'send_dm';
    }
  }

  return null;
}

export function buildCrossChatActionMessages(params: {
  intent: 'send_group' | 'send_dm' | 'dm_char' | 'add_member' | 'remove_member' | 'visit_scene';
  character: CharacterCard;
  persona: UserPersona;
  recentMessages: ChatMessage[];
  existingGroupsText: string;
  availableContactsText?: string;
  currentGroupTitle?: string;
  availableScenesText?: string;
}): OpenAIMessage[] {
  const {
    intent,
    character,
    persona,
    recentMessages,
    existingGroupsText,
    availableContactsText,
    currentGroupTitle,
    availableScenesText,
  } = params;
  const userName = persona.name.trim() || 'You';
  const snippet = recentMessages
    .slice(-6)
    .map((m) => `${m.senderId === 'user' ? userName : m.senderName}: ${m.content}`)
    .join('\n');

  if (intent === 'visit_scene') {
    return [
      {
        role: 'system',
        content:
          'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
      },
      {
        role: 'user',
        content: `Recent phone chat between ${userName} and ${character.name}:\n${snippet}\n\nAvailable in-person locations: ${availableScenesText || 'Office'}\n\nIf ${character.name} agreed to physically come over / walk into one of those locations right now (or already acted like they arrived there), output ONLY:\n[[VISIT: Exact Location Name | short in-character physical entrance action and opening line]]\nIf ${character.name} refused or is NOT physically going there right now, output ONLY: [[NONE]]`,
      },
    ];
  }

  if (intent === 'dm_char') {
    return [
      {
        role: 'system',
        content:
          'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
      },
      {
        role: 'user',
        content: `Recent conversation involving ${character.name}:\n${snippet}\n\nOther contacts: ${availableContactsText || '(None)'}\n\nIf ${character.name} wants or agreed to send a private 1-on-1 DM to ANOTHER CHARACTER (NOT ${userName}) right now, output ONLY:\n[[DM_CHAR: Exact Contact Name | the short in-character private message ${character.name} sends them]]\nIf ${character.name} wants to DM ${userName} instead, output ONLY:\n[[SEND_DM: the short private message to ${userName}]]\nIf ${character.name} did NOT send any private DM, output ONLY: [[NONE]]`,
      },
    ];
  }

  if (intent === 'add_member') {
    return [
      {
        role: 'system',
        content:
          'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
      },
      {
        role: 'user',
        content: `Recent conversation involving ${userName} and ${character.name}:\n${snippet}\n\n${currentGroupTitle ? `Current group chat: "${currentGroupTitle}"\n` : ''}Existing groups: ${existingGroupsText || '(None)'}\nAll contacts: ${availableContactsText || '(None)'}\n\nIf ${character.name} agreed to or just said they are adding a contact to a group right now, output ONLY:\n[[ADD_MEMBER: Exact Group Name | Contact1, Contact2]]\nIf ${character.name} refused or did NOT add anyone right now, output ONLY: [[NONE]]`,
      },
    ];
  }

  if (intent === 'remove_member') {
    return [
      {
        role: 'system',
        content:
          'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
      },
      {
        role: 'user',
        content: `Recent conversation involving ${userName} and ${character.name}:\n${snippet}\n\n${currentGroupTitle ? `Current group chat: "${currentGroupTitle}"\n` : ''}Existing groups: ${existingGroupsText || '(None)'}\nAll contacts: ${availableContactsText || '(None)'}\n\nIf ${character.name} agreed to or just said they are removing/kicking a contact from a group right now, output ONLY:\n[[REMOVE_MEMBER: Exact Group Name | Contact1]]\nIf ${character.name} refused or did NOT remove anyone right now, output ONLY: [[NONE]]`,
      },
    ];
  }

  if (intent === 'send_group') {
    return [
      {
        role: 'system',
        content:
          'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
      },
      {
        role: 'user',
        content: `Recent DM conversation between ${userName} and ${character.name}:\n${snippet}\n\nExisting groups ${character.name} is in: ${existingGroupsText}\n\nIf ${character.name} wants or agreed to send a message into one of those existing groups right now, output ONLY:\n[[SEND_GROUP: Exact Group Name | the short in-character message ${character.name} posts in that group]]\nIf ${character.name} refused or did NOT want to send a group message, output ONLY: [[NONE]]`,
      },
    ];
  }

  return [
    {
      role: 'system',
      content:
        'You are a strict action formatter. Output ONLY one tag and nothing else — no explanation, no quotes around the tag.',
    },
    {
      role: 'user',
      content: `Recent group conversation involving ${userName} and ${character.name}:\n${snippet}\n\nNote: Outputting [[SEND_DM: ...]] automatically creates/opens a private DM with ${userName} even if none exists yet.\nIf ${character.name} wants or agreed to send a private DM to ${userName} right now, output ONLY:\n[[SEND_DM: the short in-character private message ${character.name} sends to ${userName}]]\nIf ${character.name} refused or did NOT want to send a private DM, output ONLY: [[NONE]]`,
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
