import type { SamplerPreset } from '../types';
import { addRequestLog } from './logger';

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

function isAnthropicBase(base: string): boolean {
  return /^(?:https?:\/\/)?api\.anthropic\.com(?:\/|$)/i.test(cleanBaseUrl(base));
}

function isLocalBase(base: string): boolean {
  const b = cleanBaseUrl(base);
  return (
    /^\/kobold(?:\/|$)/i.test(b) ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(
      b,
    )
  );
}

function hasApiVersionSuffix(base: string): boolean {
  return /\/(?:v\d+(?:beta)?|openai|compatible-mode\/v\d+)$/i.test(base);
}

function apiEndpoint(base: string, path: string): string {
  const b = cleanBaseUrl(base);
  return hasApiVersionSuffix(b) ? `${b}/${path}` : `${b}/v1/${path}`;
}

function resolveApiEndpoint(base: string, path: 'models' | 'chat/completions' | 'messages'): string {
  const b = cleanBaseUrl(base);
  if (path === 'chat/completions') {
    if (/\/chat\/completions$/i.test(b)) return b;
    if (/\/messages$/i.test(b)) return b.replace(/\/messages$/i, '/chat/completions');
  }
  if (path === 'messages') {
    if (/\/messages$/i.test(b)) return b;
    if (/\/chat\/completions$/i.test(b)) return b.replace(/\/chat\/completions$/i, '/messages');
  }
  if (path === 'models' && /\/(?:chat\/completions|messages)$/i.test(b)) {
    return b.replace(/\/(?:chat\/completions|messages)$/i, '/models');
  }
  return apiEndpoint(b, path);
}

function summarizeApiError(status: number, statusText: string, errText: string): string {
  let detail = errText.trim();
  if (detail) {
    try {
      const parsed = JSON.parse(detail) as unknown;
      const root = (Array.isArray(parsed) ? parsed[0] : parsed) as
        | Record<string, unknown>
        | undefined;
      const errorValue = root?.error;
      const errorMessage =
        typeof errorValue === 'string'
          ? errorValue
          : errorValue && typeof errorValue === 'object'
            ? (errorValue as { message?: unknown }).message
            : undefined;
      const found = [
        errorMessage,
        root?.message,
        root?.detail,
      ].find((value): value is string => typeof value === 'string' && value.trim().length > 0);
      if (found) detail = found.trim();
    } catch {
      // Keep the raw text when the provider did not return JSON.
    }
  }
  detail = detail.replace(/\s+/g, ' ').trim();
  if (detail.length > 320) detail = `${detail.slice(0, 319)}…`;
  return `LLM API error (${status}): ${detail || statusText || 'Request failed'}`;
}

function adjustBodyForParamRetry(
  body: Record<string, unknown>,
  errText: string,
  status: number,
): Record<string, unknown> | null {
  if (status !== 400 && status !== 422) return null;
  const text = errText.toLowerCase();
  const next = { ...body };
  let changed = false;

  if (
    'max_tokens' in next &&
    text.includes('max_tokens') &&
    (text.includes('max_completion_tokens') ||
      text.includes('not supported') ||
      text.includes('unsupported') ||
      text.includes('unrecognized'))
  ) {
    next.max_completion_tokens = next.max_tokens;
    delete next.max_tokens;
    changed = true;
  }

  if (
    'temperature' in next &&
    text.includes('temperature') &&
    (text.includes('does not support') ||
      text.includes('not supported') ||
      text.includes('unsupported') ||
      text.includes('only the default'))
  ) {
    delete next.temperature;
    changed = true;
  }

  if (
    'top_p' in next &&
    text.includes('top_p') &&
    (text.includes('does not support') ||
      text.includes('not supported') ||
      text.includes('unsupported') ||
      text.includes('only the default'))
  ) {
    delete next.top_p;
    changed = true;
  }

  return changed ? next : null;
}

async function postCompletionRequest(
  endpoint: string,
  headers: Record<string, string>,
  initialBody: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  let body = { ...initialBody };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return res;
    const errText = await res.text().catch(() => '');
    const next =
      attempt < 3 ? adjustBodyForParamRetry(body, errText, res.status) : null;
    if (!next) {
      throw new Error(summarizeApiError(res.status, res.statusText, errText));
    }
    body = next;
  }
  throw new Error('LLM API error: request parameters were rejected');
}

function apiHeaders(base: string, apiKey?: string, withContentType = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (withContentType) headers['Content-Type'] = 'application/json';
  if (apiKey?.trim()) {
    if (isAnthropicBase(base)) headers['x-api-key'] = apiKey.trim();
    else headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }
  if (isAnthropicBase(base)) {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  return headers;
}

function toAnthropicMessages(messages: OpenAIMessage[]): {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string | Array<Record<string, unknown>> }>;
} {
  const systemParts: string[] = [];
  const out: Array<{
    role: 'user' | 'assistant';
    content: string | Array<Record<string, unknown>>;
  }> = [];

  for (const m of messages) {
    if (m.role === 'system') {
      if (typeof m.content === 'string') systemParts.push(m.content);
      else {
        for (const part of m.content) {
          if (part.type === 'text') systemParts.push(part.text);
        }
      }
      continue;
    }
    const role: 'user' | 'assistant' = m.role === 'assistant' ? 'assistant' : 'user';
    let content: string | Array<Record<string, unknown>>;
    if (typeof m.content === 'string') {
      content = m.content;
    } else {
      content = m.content.map((part) => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        const url = part.image_url.url;
        const match = url.match(/^data:([^;]+);base64,(.*)$/s);
        if (match) {
          return {
            type: 'image',
            source: { type: 'base64', media_type: match[1], data: match[2] },
          };
        }
        return { type: 'image', source: { type: 'url', url } };
      });
    }
    const last = out[out.length - 1];
    if (last && last.role === role) {
      const prev =
        typeof last.content === 'string'
          ? [{ type: 'text', text: last.content }]
          : last.content;
      const next =
        typeof content === 'string' ? [{ type: 'text', text: content }] : content;
      last.content = [...prev, ...next];
    } else {
      out.push({ role, content });
    }
  }
  if (out.length === 0) out.push({ role: 'user', content: '...' });
  return { system: systemParts.filter(Boolean).join('\n\n'), messages: out };
}

function extractAnthropicText(data: unknown): string {
  const content = (data as { content?: Array<{ type?: string; text?: string }> })?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
}

function extractCompletionText(data: unknown, format: 'openai' | 'anthropic'): string {
  if (format === 'anthropic') return extractAnthropicText(data);
  const d = data as {
    choices?: Array<{
      message?: { content?: string | Array<{ text?: string }> };
      text?: string;
    }>;
  };
  const content = d?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  return d?.choices?.[0]?.text ?? '';
}

// APIs that send no CORS headers: in dev/preview they go through the Vite proxy,
// in a static/Android WebView build direct calls are attempted as a fallback
// (works when the WebView bypasses CORS, e.g. allowUniversalAccessFromFileURLs).
// Returns the direct and proxied base for the same endpoint, in the best order.
function candidateBases(rawUrl: string): string[] {
  const base = cleanBaseUrl(rawUrl);
  const isNvidia = /^(?:https?:\/\/)?integrate\.api\.nvidia\.com(?:\/|$)/i.test(base) ||
    /^\/api\/nvidia(?:\/|$)/i.test(base);
  const isOpenAi = /^(?:https?:\/\/)?api\.openai\.com(?:\/|$)/i.test(base) ||
    /^\/api\/openai(?:\/|$)/i.test(base);
  if (!isNvidia && !isOpenAi) return [base];

  let direct: string;
  let proxied: string;
  if (isNvidia) {
    direct = /^\/api\/nvidia/i.test(base)
      ? base.replace(/^\/api\/nvidia/i, 'https://integrate.api.nvidia.com')
      : base.replace(/^(?:https?:\/\/)?integrate\.api\.nvidia\.com/i, 'https://integrate.api.nvidia.com');
    proxied = base.replace(/^(?:https?:\/\/)?integrate\.api\.nvidia\.com/i, '/api/nvidia');
  } else {
    direct = /^\/api\/openai/i.test(base)
      ? base.replace(/^\/api\/openai/i, 'https://api.openai.com')
      : base.replace(/^(?:https?:\/\/)?api\.openai\.com/i, 'https://api.openai.com');
    proxied = base.replace(/^(?:https?:\/\/)?api\.openai\.com/i, '/api/openai');
  }

  // Dev server: route CORS-less APIs through the Vite proxy built into `npm run dev`.
  // Production build: call the API directly (the Android app's native CORS bypass
  // handles it; fall back to a proxy if one exists, e.g. `vite preview`).
  const ordered = import.meta.env.DEV ? [proxied, direct] : [direct, proxied];
  return [...new Set(ordered)];
}

// Remembers which candidate base worked last for a given user-entered URL,
// so a dead candidate isn't retried on every request.
const preferredBaseByUrl = new Map<string, string>();

function orderedBases(rawUrl: string): string[] {
  const candidates = candidateBases(rawUrl);
  const preferred = preferredBaseByUrl.get(rawUrl.trim());
  if (preferred && candidates.includes(preferred)) {
    return [preferred, ...candidates.filter((c) => c !== preferred)];
  }
  return candidates;
}

function rememberBase(rawUrl: string, base: string) {
  preferredBaseByUrl.set(rawUrl.trim(), base);
}

function keepMostInformativeError(prev: unknown, next: unknown): unknown {
  const prevIsApi =
    prev instanceof Error && prev.message.startsWith('LLM API error');
  if (prevIsApi) return prev;
  return next;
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

function extractModelIds(data: unknown): string[] {
  const root = data as Record<string, unknown> | undefined;
  const list: unknown[] = Array.isArray(root?.data)
    ? (root.data as unknown[])
    : Array.isArray(root?.models)
      ? (root.models as unknown[])
      : Array.isArray(data)
        ? (data as unknown[])
        : [];
  const ids = list
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (!item || typeof item !== 'object') return '';
      const obj = item as Record<string, unknown>;
      const value = obj.id ?? obj.name ?? obj.model;
      return typeof value === 'string' ? value.trim() : '';
    })
    .map((id) => id.replace(/^models\//, ''))
    .filter(Boolean);
  return [...new Set(ids)];
}

export async function fetchAvailableModelsDetailed(
  baseUrl: string,
  apiKey?: string,
  logOperation?: string,
): Promise<{ models: string[]; error?: string; via?: string }> {
  let lastError = '';
  const recordError = (msg: string) => {
    const isNetwork = (value: string) =>
      /network error|failed to fetch|load failed|cors/i.test(value);
    if (!lastError || (isNetwork(lastError) && !isNetwork(msg))) lastError = msg;
  };
  const logModels = (count: number) => {
    if (!logOperation) return;
    addRequestLog({
      operation: logOperation,
      status: 'success',
      detail: `${count} model${count === 1 ? '' : 's'} available`,
    });
  };

  for (const base of orderedBases(baseUrl)) {
    const headers = apiHeaders(base, apiKey);
    // Local KoboldCpp exposes /api/v1/model (single active model)
    if (!hasApiVersionSuffix(base) && !isAnthropicBase(base) && isLocalBase(base)) {
      try {
        const res = await fetch(`${base}/api/v1/model`, { cache: 'no-store', headers });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.result) {
            rememberBase(baseUrl, base);
            logModels(1);
            return { models: [String(data.result)], via: base };
          }
        } else {
          recordError(`HTTP ${res.status} from ${base}/api/v1/model`);
        }
      } catch (err) {
        const msg = (err as Error)?.message || 'Network error';
        recordError(
          /failed to fetch|networkerror|load failed/i.test(msg)
            ? `Network or CORS blocked (${base}/api/v1/model)`
            : `${msg} (${base}/api/v1/model)`,
        );
      }
    }

    const modelsUrl = resolveApiEndpoint(base, 'models');
    try {
      const res = await fetch(modelsUrl, { cache: 'no-store', headers });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        const ids = extractModelIds(data);
        if (ids.length > 0) {
          rememberBase(baseUrl, base);
          logModels(ids.length);
          return { models: ids, via: base };
        }
        recordError('Server answered but returned no model list (is this an API endpoint?)');
      } else {
        const errText = await res.text().catch(() => '');
        recordError(summarizeApiError(res.status, res.statusText, errText));
      }
    } catch (err) {
      const msg = (err as Error)?.message || 'Network error';
      recordError(
        /failed to fetch|networkerror|load failed/i.test(msg)
          ? `Network or CORS blocked (${modelsUrl})`
          : `${msg} (${modelsUrl})`,
      );
    }
  }

  const error = lastError || 'Connection failed (network or CORS blocked)';
  if (logOperation) {
    addRequestLog({ operation: logOperation, status: 'error', detail: error });
  }
  return { models: [], error };
}

export async function fetchAvailableModels(
  baseUrl: string,
  apiKey?: string,
  logOperation?: string,
): Promise<string[]> {
  return (await fetchAvailableModelsDetailed(baseUrl, apiKey, logOperation)).models;
}

export async function checkKoboldModel(
  baseUrl: string,
  apiKey?: string,
  logOperation?: string,
): Promise<{ online: boolean; model: string | null; error?: string }> {
  const res = await fetchAvailableModelsDetailed(baseUrl, apiKey, logOperation);
  if (res.models.length > 0) {
    return { online: true, model: res.models[0] };
  }
  return { online: false, model: null, error: res.error };
}

// Cache of auto-resolved model names (when Model Name is left blank).
const autoModelCache = new Map<string, { name: string | null; ts: number }>();
const AUTO_MODEL_TTL = 5 * 60_000;

function pickAutoModel(models: string[]): string | null {
  if (models.length === 0) return null;
  // Skip non-chat models commonly listed by hosted APIs
  // (embeddings, rerankers, guards, code-only, audio/image/video, etc.)
  const skip =
    /(embed|rerank|reward|guard|pii|detector|moderation|calibration|decider|safety|starcoder|codestral|code-|codex|coder|whisper|tts|audio|transcribe|speech|realtime|image|dall-?e|sora|video|diffusion|clip|parse|translate|search|deep-research|computer-use|music|voice|aqa|babbage|davinci|curie|text-similarity|text-search)/i;
  const chat =
    /(instruct|chat|kimi|minimax|qwen|glm|nemotron|llama|deepseek|mistral|gemma|gpt|claude|gemini|grok|command|nova|phi|mixtral|omni|inkling|laguna|step|yi-|internlm|baichuan|sonnet|opus|haiku|\bo[1-9](?=[-_]|$))/i;
  const usable = models.filter((m) => !skip.test(m));

  const score = (m: string): number => {
    let s = 0;
    if (/(lightning|flash)/i.test(m)) s += 4;
    else if (/(mini|nano)/i.test(m)) s += 3;
    else if (/bolt/i.test(m)) s += 2;
    if (/nemotron/i.test(m)) s += 1;
    if (chat.test(m)) s += 1;
    return s;
  };

  const ranked = [...usable].sort((a, b) => score(b) - score(a));
  return ranked.find((m) => score(m) > 0) || usable[0] || models[0];
}

export async function resolveModelName(
  baseUrl: string,
  apiKey?: string,
): Promise<string | null> {
  const key = `${baseUrl.trim()}::${apiKey?.trim() || ''}`;
  const cached = autoModelCache.get(key);
  if (cached && Date.now() - cached.ts < AUTO_MODEL_TTL) return cached.name;
  const models = await fetchAvailableModels(baseUrl, apiKey);
  if (models.length === 0) return null;
  const name = pickAutoModel(models);
  autoModelCache.set(key, { name, ts: Date.now() });
  return name;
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
  const sanitized = sanitizeMessages(messages);

  if (isAnthropicBase(base)) {
    const headers = apiHeaders(base, apiKey, true);
    const converted = toAnthropicMessages(sanitized);
    const body: Record<string, unknown> = {
      model: modelName?.trim() || 'claude-3-5-haiku-latest',
      max_tokens: preset.max_tokens,
      messages: converted.messages,
      temperature: preset.temperature,
      top_p: preset.top_p,
      stream,
    };
    if (converted.system) body.system = converted.system;
    if (preset.top_k > 0) body.top_k = preset.top_k;
    if (preset.stopSequences.length > 0) body.stop_sequences = preset.stopSequences;
    return {
      endpoint: resolveApiEndpoint(base, 'messages'),
      headers,
      body,
      format: 'anthropic' as const,
    };
  }

  const isStrictOpenAi = !isLocalBase(base);
  const headers = apiHeaders(base, apiKey, true);
  const model = modelName?.trim() || 'koboldcpp';
  const isOpenAiReasoningModel =
    /api\.openai\.com/i.test(base) && /^(?:o[1-9](?:-|$)|gpt-5(?:-|$))/i.test(model);
  const body: Record<string, unknown> = {
    model,
    messages: sanitized,
    stream,
  };

  if (isOpenAiReasoningModel) {
    body.max_completion_tokens = preset.max_tokens;
  } else {
    body.temperature = preset.temperature;
    body.top_p = preset.top_p;
    body.max_tokens = preset.max_tokens;
  }

  if (!isStrictOpenAi) {
    body.min_p = preset.min_p;
    body.top_k = preset.top_k;
    body.rep_pen = preset.rep_pen;
    body.repetition_penalty = preset.rep_pen;
  }

  if (preset.stopSequences.length > 0) {
    body.stop = preset.stopSequences;
  }

  return {
    endpoint: resolveApiEndpoint(base, 'chat/completions'),
    headers,
    body,
    format: 'openai' as const,
  };
}

export async function generateChatCompletion(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const logModel = params.modelName?.trim() || 'Auto';
  try {
    const modelName =
      params.modelName?.trim() ||
      (await resolveModelName(params.baseUrl, params.apiKey)) ||
      undefined;
    let lastError: unknown = new Error('LLM API request failed');
    for (const base of orderedBases(params.baseUrl)) {
      const { endpoint, headers, body, format } = buildCompletionRequest({
        ...params,
        baseUrl: base,
        modelName,
        stream: false,
      });
      try {
        const res = await postCompletionRequest(endpoint, headers, body, params.signal);
        const data = await res.json();
        rememberBase(params.baseUrl, base);
        const text = extractCompletionText(data, format).trim();
        addRequestLog({ operation: 'Chat request', model: logModel, status: 'success' });
        return text;
      } catch (err) {
        if (params.signal?.aborted) throw err;
        lastError = keepMostInformativeError(lastError, err);
      }
    }
    throw lastError;
  } catch (err) {
    addRequestLog({
      operation: 'Chat request',
      model: logModel,
      status: 'error',
      detail: params.signal?.aborted ? 'Cancelled' : (err as Error)?.message || String(err),
    });
    throw err;
  }
}

async function generateChatCompletionStreamInternal(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  signal?: AbortSignal;
  onDelta: (accumulated: string, chunk: string) => void;
}): Promise<string> {
  const { onDelta, signal } = params;
  const modelName =
    params.modelName?.trim() ||
    (await resolveModelName(params.baseUrl, params.apiKey)) ||
    undefined;
  let res: Response | null = null;
  let format: 'openai' | 'anthropic' = 'openai';
  let lastError: unknown = new Error('LLM API request failed');
  for (const base of orderedBases(params.baseUrl)) {
    const built = buildCompletionRequest({
      ...params,
      baseUrl: base,
      modelName,
      stream: true,
    });
    const { endpoint, headers, body } = built;
    try {
      const attempt = await postCompletionRequest(endpoint, headers, body, signal);

      const contentType = attempt.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        throw new Error('LLM API error: unexpected HTML response (API proxy unavailable)');
      }

      res = attempt;
      format = built.format;
      rememberBase(params.baseUrl, base);
      break;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = keepMostInformativeError(lastError, err);
    }
  }
  if (!res) throw lastError;

  const contentType = res.headers.get('content-type') || '';
  if (!res.body || !contentType.includes('text/event-stream')) {
    const data = await res.json();
    const full = extractCompletionText(data, format);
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
          (parsed?.type === 'content_block_delta' ? parsed?.delta?.text : undefined) ??
          (parsed?.type === 'content_block_start' ? parsed?.content_block?.text : undefined) ??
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

export async function generateChatCompletionStream(params: {
  baseUrl: string;
  messages: OpenAIMessage[];
  preset: SamplerPreset;
  apiKey?: string;
  modelName?: string;
  signal?: AbortSignal;
  onDelta: (accumulated: string, chunk: string) => void;
}): Promise<string> {
  const logModel = params.modelName?.trim() || 'Auto';
  try {
    const result = await generateChatCompletionStreamInternal(params);
    addRequestLog({ operation: 'Streaming request', model: logModel, status: 'success' });
    return result;
  } catch (err) {
    addRequestLog({
      operation: 'Streaming request',
      model: logModel,
      status: 'error',
      detail: params.signal?.aborted
        ? 'Cancelled'
        : (err as Error)?.message || String(err),
    });
    throw err;
  }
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
