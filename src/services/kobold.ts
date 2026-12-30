import type { SamplerPreset } from '../types';

export type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAIContentPart[];
  name?: string;
}

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '') || '/kobold';
}

/**
 * Strips unpaired UTF-16 surrogates (which happen when emojis are sliced mid-pair)
 * so Python/KoboldCpp UTF-8 encoder never throws "surrogates not allowed".
 */
export function sanitizeUtf8(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += str[i] + str[i + 1];
        i++;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // drop lone low surrogate
    } else {
      out += str[i];
    }
  }
  return out;
}

function sanitizeMessages(messages: OpenAIMessage[]): OpenAIMessage[] {
  return messages.map((m) => {
    if (typeof m.content === 'string') {
      return { ...m, content: sanitizeUtf8(m.content) };
    }
    return {
      ...m,
      content: m.content.map((part) =>
        part.type === 'text' ? { ...part, text: sanitizeUtf8(part.text) } : part,
      ),
    };
  });
}

export async function checkKoboldModel(
  baseUrl: string,
  apiKey?: string,
): Promise<{ online: boolean; model: string | null }> {
  const base = cleanBaseUrl(baseUrl);
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  try {
    const res = await fetch(`${base}/api/v1/model`, { cache: 'no-store', headers });
    if (res.ok) {
      const data = await res.json();
      if (data?.result) {
        return { online: true, model: String(data.result) };
      }
    }
  } catch {
    // try OpenAI /v1/models fallback
  }

  try {
    const res = await fetch(`${base}/v1/models`, { cache: 'no-store', headers });
    if (res.ok) {
      const data = await res.json();
      const firstId = data?.data?.[0]?.id;
      return { online: true, model: firstId ? String(firstId) : 'Connected' };
    }
  } catch {
    // offline
  }

  return { online: false, model: null };
}

function buildCompletionRequest(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  stream: boolean;
}) {
  const { baseUrl, messages, preset, apiKey, modelName, stream } = params;
  const base = cleanBaseUrl(baseUrl);
  const isStrictOpenAi = /api\.openai\.com/i.test(base);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  const body: Record<string, unknown> = {
    model: modelName?.trim() || 'koboldcpp',
    messages: sanitizeMessages(messages),
    temperature: preset.temperature,
    top_p: preset.top_p,
    max_tokens: preset.max_tokens,
    stream,
  };

  if (!isStrictOpenAi) {
    body.min_p = preset.min_p;
    body.top_k = preset.top_k;
    body.rep_pen = preset.rep_pen;
    body.repetition_penalty = preset.rep_pen;
  }

  if (preset.stopSequences.length > 0) {
    body.stop = preset.stopSequences;
  }

  const endpoint = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  return { endpoint, headers, body };
}

export async function generateChatCompletion(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { endpoint, headers, body } = buildCompletionRequest({ ...params, stream: false });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM API error (${res.status}): ${errText || res.statusText}`);
  }

  const data = await res.json();
  const content: string =
    data?.choices?.[0]?.message?.content ??
    data?.choices?.[0]?.text ??
    '';

  return content.trim();
}

export async function generateChatCompletionStream(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  signal?: AbortSignal;
  onDelta: (accumulated: string, chunk: string) => void;
}): Promise<string> {
  const { onDelta, signal } = params;
  const { endpoint, headers, body } = buildCompletionRequest({ ...params, stream: true });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM API error (${res.status}): ${errText || res.statusText}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.body || !contentType.includes('text/event-stream')) {
    const data = await res.json();
    const full: string =
      data?.choices?.[0]?.message?.content ??
      data?.choices?.[0]?.text ??
      '';
    if (full) onDelta(full, full);
    return full.trim();
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payload);
        const delta: string =
          parsed?.choices?.[0]?.delta?.content ??
          parsed?.choices?.[0]?.text ??
          '';
        if (delta) {
          accumulated += delta;
          onDelta(accumulated, delta);
        }
      } catch {
        // Ignore partial or non-JSON SSE keepalive lines
      }
    }
  }

  return accumulated.trim();
}

export interface AiCreateGroupAction {
  type: 'create_group';
  title: string;
  memberNames: string[];
  initialMessage?: string;
}

export interface AiSideDmAction {
  type: 'send_dm';
  content: string;
}

export interface AiCharDmAction {
  type: 'dm_char';
  targetName: string;
  content: string;
}

export interface AiSendGroupAction {
  type: 'send_group';
  groupTitle: string;
  content: string;
}

export interface AiReactAction {
  type: 'react';
  emoji: string;
}

export interface AiVoiceAction {
  type: 'voice';
  transcript: string;
  durationSec: number;
}

export interface AiPhotoAction {
  type: 'photo';
  description: string;
}

export interface AiStatusAction {
  type: 'status';
  status: string;
}

export interface AiMoodAction {
  type: 'mood';
  mood: string;
}

export interface AiRelationshipAction {
  type: 'relationship';
  delta: number;
  label?: string;
}

export interface AiStickerAction {
  type: 'sticker';
  name: string;
}

export interface AiVisitSceneAction {
  type: 'visit_scene';
  location: string;
  content?: string;
}

export interface AiLeaveSceneAction {
  type: 'leave_scene';
}

export interface AiAddMemberAction {
  type: 'add_member';
  memberNames: string[];
  groupTitle?: string;
}

export interface AiRemoveMemberAction {
  type: 'remove_member';
  memberNames: string[];
  groupTitle?: string;
}

export type AiParsedAction =
  | AiCreateGroupAction
  | AiSideDmAction
  | AiCharDmAction
  | AiSendGroupAction
  | AiAddMemberAction
  | AiRemoveMemberAction
  | AiReactAction
  | AiVoiceAction
  | AiPhotoAction
  | AiStatusAction
  | AiMoodAction
  | AiRelationshipAction
  | AiStickerAction
  | AiVisitSceneAction
  | AiLeaveSceneAction;

export function extractAiActions(rawText: string): {
  cleanedText: string;
  actions: AiParsedAction[];
} {
  const actions: AiParsedAction[] = [];
  let cleaned = rawText;

  // Match [[CREATE_GROUP: title | member1, member2 | optional first message]]
  // Tolerates spaces/underscores ("CREATES GROUP", "NEW GROUP"), single/double brackets,
  // and if the opening message is written as a trailing bubble right after the tag, captures it too.
  const createGroupRegex =
    /\[{1,2}\s*(?:CREATE[SD]?[\s_]+GROUP|NEW[\s_]+GROUP)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(createGroupRegex, (fullMatch, inner: string, offset: number, fullStr: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const title = parts[0] || '';
    const memberNames = (parts[1] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    let initialMessage = parts.slice(2).join('|').trim() || undefined;

    // If no 3rd pipe segment was provided, check if the model wrote the group's opening message
    // immediately after the tag (as the final text after ||| or newline)
    if (!initialMessage) {
      const after = fullStr.slice(offset + fullMatch.length).trim();
      const trailingClean = after
        .replace(/^\|{2,}\s*/, '')
        .replace(/\[{1,2}[\s\S]*?\]{1,2}/g, '')
        .trim();
      if (trailingClean && offset > 0) {
        initialMessage = trailingClean;
      }
    }

    if (title || memberNames.length > 0) {
      actions.push({
        type: 'create_group',
        title: title || 'New Group',
        memberNames,
        initialMessage,
      });
    }
    // If we captured the trailing text as initialMessage, strip it from the DM reply too
    if (!parts[2] && initialMessage) {
      return '__STRIP_AFTER_CREATE_GROUP__';
    }
    return '';
  });
  if (cleaned.includes('__STRIP_AFTER_CREATE_GROUP__')) {
    cleaned = cleaned.split('__STRIP_AFTER_CREATE_GROUP__')[0];
  }

  // Match [[SEND_GROUP: Group Name | message]]
  const sendGroupRegex = /\[{1,2}\s*SEND[S]?[\s_]+GROUP\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(sendGroupRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const groupTitle = parts[0] || '';
    const content = parts.slice(1).join('|').trim();
    if (groupTitle && content) {
      actions.push({
        type: 'send_group',
        groupTitle,
        content,
      });
    }
    return '';
  });

  // Match [[ADD_MEMBER: Contact1, Contact2]] or [[ADD_MEMBER: Group Name | Contact1, Contact2]]
  const addMemberRegex =
    /\[{1,2}\s*(?:ADD[S]?[\s_]+MEMBER[S]?|ADD[S]?[\s_]+TO[\s_]+GROUP)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(addMemberRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const groupTitle = parts.length >= 2 ? parts[0] || undefined : undefined;
    const rawMembers = parts.length >= 2 ? parts[1] || '' : parts[0] || '';
    const memberNames = rawMembers
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (memberNames.length > 0) {
      actions.push({
        type: 'add_member',
        memberNames,
        groupTitle,
      });
    }
    return '';
  });

  // Match [[REMOVE_MEMBER: Contact1]] or [[REMOVE_MEMBER: Group Name | Contact1]]
  const removeMemberRegex =
    /\[{1,2}\s*(?:REMOVE[SD]?[\s_]+MEMBER[S]?|KICK[S]?[\s_]+MEMBER[S]?|KICK)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(removeMemberRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const groupTitle = parts.length >= 2 ? parts[0] || undefined : undefined;
    const rawMembers = parts.length >= 2 ? parts[1] || '' : parts[0] || '';
    const memberNames = rawMembers
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (memberNames.length > 0) {
      actions.push({
        type: 'remove_member',
        memberNames,
        groupTitle,
      });
    }
    return '';
  });

  // Match [[REACT: 😂]], [REACTION: ❤️], [Reacting to: "..." ✅], [Reacted with 🔥]
  const reactRegex =
    /\[{1,2}\s*(?:REACT(?:ION|ED(?:\s+WITH)?|ING(?:\s+TO)?)?)\s*[:\-]?\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(reactRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const emojiMatch = cleanInner.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2700}-\u{27BF}]/u);
    const emoji = emojiMatch ? emojiMatch[0] : cleanInner.split(/\s+/)[0];
    if (emoji && emoji.length <= 6) {
      actions.push({ type: 'react', emoji });
    }
    return '';
  });

  // Match [[VOICE: spoken transcript]]
  const voiceRegex = /\[{1,2}\s*(?:VOICE|AUDIO)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(voiceRegex, (_match, inner: string) => {
    const transcript = inner.replace(/\]+$/, '').trim();
    if (transcript) {
      const durationSec = Math.max(2, Math.min(59, Math.round(transcript.length / 13)));
      actions.push({ type: 'voice', transcript, durationSec });
    }
    return '';
  });

  // Match [[PHOTO: description]] and inline "[Photo sent]: description" slips
  const photoRegex = /\[{1,2}\s*(?:PHOTO|IMAGE|PIC|SELFIE)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(photoRegex, (_match, inner: string) => {
    const description = inner.replace(/\]+$/, '').trim();
    if (description) {
      actions.push({ type: 'photo', description });
    }
    return '';
  });
  const photoSentRegex =
    /\[{1,2}\s*(?:PHOTO|IMAGE|PIC|SELFIE)\s+SENT\s*\]{1,2}\s*[:\-–—]\s*([^\n]+)/gi;
  cleaned = cleaned.replace(photoSentRegex, (_match, inner: string) => {
    const description = inner.replace(/\]+$/, '').trim();
    if (description) {
      actions.push({ type: 'photo', description });
    }
    return '';
  });

  // Match [[STATUS: short status]]
  const statusRegex = /\[{1,2}\s*STATUS\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(statusRegex, (_match, inner: string) => {
    const status = inner.replace(/\]+$/, '').trim().slice(0, 40);
    if (status) {
      actions.push({ type: 'status', status });
    }
    return '';
  });

  // Match [[MOOD: emotional mood]]
  const moodRegex = /\[{1,2}\s*MOOD\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(moodRegex, (_match, inner: string) => {
    const mood = inner.replace(/\]+$/, '').trim().slice(0, 28);
    if (mood) {
      actions.push({ type: 'mood', mood });
    }
    return '';
  });

  // Match [[REL: +2 | Close Friend]] or [[RELATIONSHIP: -1 | Annoyed]]
  const relRegex = /\[{1,2}\s*(?:REL|RELATIONSHIP|AFFINITY)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(relRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const numMatch = (parts[0] || '').match(/[+-]?\d+/);
    const rawDelta = numMatch ? parseInt(numMatch[0], 10) : 0;
    const delta = Math.max(-5, Math.min(5, rawDelta));
    const label = (parts[1] || (!numMatch ? parts[0] : '') || '').trim().slice(0, 28) || undefined;
    if (delta !== 0 || label) {
      actions.push({ type: 'relationship', delta, label });
    }
    return '';
  });

  // Match [[STICKER: sticker_name]]
  const stickerRegex = /\[{1,2}\s*STICKER\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(stickerRegex, (_match, inner: string) => {
    const name = inner.replace(/\]+$/, '').trim().slice(0, 48);
    if (name) {
      actions.push({ type: 'sticker', name });
    }
    return '';
  });

  // Match [[DM_CHAR: ContactName | private message to another character]]
  const dmCharRegex =
    /\[{1,2}\s*(?:DM[\s_]+CHAR(?:ACTER)?|TEXT[\s_]+CHAR(?:ACTER)?|MESSAGE[\s_]+CHAR(?:ACTER)?)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(dmCharRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const targetName = parts[0] || '';
    const content = parts.slice(1).join('|').trim();
    if (targetName && content) {
      actions.push({
        type: 'dm_char',
        targetName,
        content,
      });
    }
    return '';
  });

  // Also catch natural LLM slip like "**Oli → Tokiko:** hey babe..." or "Oli -> Tokiko: ..."
  const arrowDmRegex =
    /(?:^|\n)\s*(?:\*{0,2})[^*\n:→>]{2,28}\s*(?:→|->)\s*([^*\n:]{2,28}?)\s*(?:\*{0,2})\s*:\s*([^\n]+)/g;
  cleaned = cleaned.replace(arrowDmRegex, (_match, targetName: string, content: string) => {
    const cleanTarget = targetName.replace(/\*+/g, '').trim();
    const cleanContent = content.trim();
    if (cleanTarget && cleanContent) {
      actions.push({
        type: 'dm_char',
        targetName: cleanTarget,
        content: cleanContent,
      });
    }
    return '';
  });

  // Match [[VISIT: Office | optional entrance line]] or [[ENTER: Office | ...]]
  const visitRegex =
    /\[{1,2}\s*(?:VISIT(?:_SCENE)?|GO[\s_]+TO|ENTER(?:_ROOM)?|COME[\s_]+OVER)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(visitRegex, (_match, inner: string) => {
    const cleanInner = inner.replace(/\]+$/, '').trim();
    const parts = cleanInner.split('|').map((s) => s.trim());
    const location = parts[0] || 'Office';
    const content = parts.slice(1).join('|').trim() || undefined;
    if (location) {
      actions.push({ type: 'visit_scene', location, content });
    }
    return '';
  });

  // Match [[LEAVE_SCENE]] / [[LEAVE_ROOM]]
  const leaveRegex = /\[{1,2}\s*LEAVE(?:[\s_]+(?:SCENE|ROOM|OFFICE))?\s*\]{1,2}/gi;
  cleaned = cleaned.replace(leaveRegex, () => {
    actions.push({ type: 'leave_scene' });
    return '';
  });

  // Match [[SEND_DM: private message]] (also accepts [SEND_DM: ...], [[DM: ...]], [[PRIVATE_DM: ...]])
  const sendDmRegex = /\[{1,2}\s*(?:SEND_DM|PRIVATE_DM|DM)\s*:\s*([\s\S]*?)(?:\]{1,2}|$)/gi;
  cleaned = cleaned.replace(sendDmRegex, (_match, inner: string) => {
    const content = inner.replace(/\]+$/, '').trim();
    if (content) {
      actions.push({
        type: 'send_dm',
        content,
      });
    }
    return '';
  });

  return { cleanedText: cleaned.trim(), actions };
}

export function isIdleSkipResponse(rawText: string): boolean {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  if (!cleaned) return true;
  return /^\[{1,2}\s*(?:SKIP(?:PING|PED)?|NO_REPLY|SILENCE|NONE|WAIT)\s*\]{1,2}(?:\s*[—\-–:].*)?\.?$/i.test(
    cleaned,
  );
}

export function parseNaturalMediaBubble(bubbleText: string): {
  kind: 'text' | 'voice' | 'photo';
  content: string;
  durationSec?: number;
} {
  // Match natural LLM outputs like "[Voice Message 0:15]: ...", "[Voice note]: ...", "(Audio 0:08) ..."
  const voiceMatch = bubbleText.match(
    /^[\[(]\s*(?:voice\s*(?:message|note|clip|memo)?|audio\s*(?:message|note|clip)?)\s*(?:(\d+):(\d{2})|(\d+)\s*(?:s|sec|")?)?\s*[\])]\s*[:\-–—]?\s*([\s\S]+)$/i,
  );
  if (voiceMatch) {
    const mins = voiceMatch[1] ? parseInt(voiceMatch[1], 10) : 0;
    const secs = voiceMatch[2]
      ? parseInt(voiceMatch[2], 10)
      : voiceMatch[3]
        ? parseInt(voiceMatch[3], 10)
        : 0;
    const content = voiceMatch[4].trim();
    const parsedDur = mins * 60 + secs;
    const durationSec =
      parsedDur > 0 ? Math.min(180, parsedDur) : Math.max(2, Math.min(59, Math.round(content.length / 13)));
    return { kind: 'voice', content, durationSec };
  }

  // Match natural LLM outputs like "[Photo]: ...", "[Selfie]: ...", "[Image sent]: ..."
  const photoMatch = bubbleText.match(
    /^[\[(]\s*(?:photo|image|picture|pic|selfie)(?:\s+sent)?\s*[\])]\s*[:\-–—]?\s*([\s\S]+)$/i,
  );
  if (photoMatch) {
    return { kind: 'photo', content: photoMatch[1].trim() };
  }

  return { kind: 'text', content: bubbleText };
}

export function cleanAndSplitBubbles(
  rawText: string,
  characterName: string,
  delimiter: string,
  stripRoleplayAsterisks: boolean,
  preserveNarration = false,
): string[] {
  let text = rawText.trim();
  if (!text) return [];

  // Strip reasoning blocks if a model emits <think>...</think>
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Strip leaked [[SKIP]] / [[SKIPPING ...]] meta-tags (even with extra words inside brackets)
  text = text
    .replace(
      /(?:^|\n+)\s*\[{1,2}\s*(?:SKIP(?:PING|PED)?|NO_REPLY|SILENCE|NONE)\b[^\]]*\]{1,2}(?:\s*[—\-–:][^\n]*)?(?:\n|$)/gi,
      '\n',
    )
    .replace(/\[{1,2}\s*(?:SKIP(?:PING|PED)?|NO_REPLY|SILENCE|NONE)\b[^\]]*\]{1,2}/gi, '')
    .trim();

  const namePrefixRegex = new RegExp(
    `^\\s*(?:\\[?${characterName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]?\\s*[:\\-]\\s*)`,
    'i',
  );

  // In-person scenes keep full multi-paragraph RP narration intact without SMS bubble splitting or stripping *actions*
  if (preserveNarration) {
    const cleanedScene = text
      .replace(namePrefixRegex, '')
      .replace(/\s*\|{2,}\s*/g, '\n\n')
      .trim();
    return cleanedScene ? [cleanedScene] : [];
  }

  // Split by configured delimiter first (when default '|||' is used, also accept '||' slips from quantized models)
  const escDelim = delimiter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let parts: string[];
  if (delimiter === '|||' && /\|{2,}/.test(text)) {
    parts = text.split(/\s*\|{2,}\s*/);
  } else if (delimiter && new RegExp(escDelim).test(text)) {
    parts = text.split(delimiter);
  } else {
    parts = text.split(/\n{2,}/);
  }

  const bubbles: string[] = [];
  for (let part of parts) {
    part = part.trim();
    if (!part) continue;

    // Remove accidental "CharName: " prefix
    part = part.replace(namePrefixRegex, '').trim();

    const stageDirWords =
      '(?:sighs?|smiles?|grins?|smirks?|laughs?|chuckles?|giggles?|blushes?|pouts?|frowns?|nods?|shrugs?|stares?|looks?\\s+away|glances?|walks?|runs?|sits?|stands?|leans?|crosses?\\s+(?:her|his|their)?\\s*arms?|puts?\\s+down|clears?\\s+throat|yawns?|rolls?\\s+(?:her|his|their)?\\s*eyes?|shakes?\\s+(?:her|his|their)?\\s*head|face\\s+(?:turns?|completely)\\s+red|huffs?|groans?|gulps?|mumbles?|whispers?|mutters?|snorts?|coughs?|sweats?|shivers?|trembles?|blinks?|winks?|waves?|pauses?|hesitates?|types?|typing|softly|quietly|gently|shyly|nervously|hesitantly|teasingly|playfully|warmly|tenderly|excitedly|nervous|watching\\s+the\\s+screen|watching\\s+the\\s+messages)';

    if (stripRoleplayAsterisks) {
      part = part
        .replace(/\*[^*\n]+\*/g, '')
        .replace(new RegExp(`\\(\\s*(?:[^()\\n]{0,80}\\b${stageDirWords}\\b[^()\\n]{0,80})\\s*\\)`, 'gi'), '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    } else {
      // Even when *emphasis* is allowed, strip obvious SillyTavern-style *stage directions* and (stage directions)
      part = part
        .replace(new RegExp(`\\*(?:[^*\\n]{0,80}\\b${stageDirWords}\\b[^*\\n]{0,80})\\*`, 'gi'), '')
        .replace(new RegExp(`\\(\\s*(?:[^()\\n]{0,80}\\b${stageDirWords}\\b[^()\\n]{0,80})\\s*\\)`, 'gi'), '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    // Remove wrapping quotes if the entire bubble is quoted like "hey"
    if (
      (part.startsWith('"') && part.endsWith('"') && part.length > 2) ||
      (part.startsWith('“') && part.endsWith('”') && part.length > 2)
    ) {
      part = part.slice(1, -1).trim();
    }

    // Clamp runaway quantized emoji spam (e.g. 80x 👋 in a row -> max 3)
    part = part.replace(/([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}])(?:\s*\1){3,}/gu, '$1$1$1');

    // Skip divider-only bubbles like "---" or "***"
    if (/^[-_*—–\s]{2,}$/.test(part)) continue;

    if (part) {
      bubbles.push(part);
    }
  }

  return bubbles.slice(0, 6);
}
