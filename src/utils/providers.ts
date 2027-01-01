import type { ApiMode } from '../types';

export interface ProviderPreset {
  id: string;
  label: string;
  mode: ApiMode;
  /** Default OpenAI-compatible base URL. Empty for Custom. */
  url: string;
  /** Anthropic uses the native Messages API instead of OpenAI chat completions. */
  format?: 'openai' | 'anthropic';
  keyHint?: string;
  description?: string;
}

export const PROVIDERS: ProviderPreset[] = [
  // Local
  {
    id: 'koboldcpp',
    label: 'KoboldCpp',
    mode: 'local',
    url: '/kobold',
    keyHint: 'Optional — leave blank for local',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    mode: 'local',
    url: 'http://localhost:11434/v1',
    keyHint: 'Optional — leave blank for local',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    mode: 'local',
    url: 'http://localhost:1234/v1',
    keyHint: 'Optional — leave blank for local',
  },
  {
    id: 'llamacpp',
    label: 'llama.cpp',
    mode: 'local',
    url: 'http://localhost:8080/v1',
    keyHint: 'Optional — leave blank for local',
  },
  // Hosted APIs
  {
    id: 'openai',
    label: 'OpenAI',
    mode: 'api',
    url: 'https://api.openai.com/v1',
    keyHint: 'sk-…',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    mode: 'api',
    url: 'https://api.anthropic.com/v1',
    format: 'anthropic',
    keyHint: 'sk-ant-…',
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    mode: 'api',
    url: 'https://api.x.ai/v1',
    keyHint: 'xai-…',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    mode: 'api',
    url: 'https://api.deepseek.com/v1',
    keyHint: 'sk-…',
  },
  {
    id: 'qwen',
    label: 'Qwen (DashScope)',
    mode: 'api',
    url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyHint: 'sk-…',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    mode: 'api',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyHint: 'AIza…',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    mode: 'api',
    url: 'https://openrouter.ai/api/v1',
    keyHint: 'sk-or-…',
  },
  {
    id: 'groq',
    label: 'Groq',
    mode: 'api',
    url: 'https://api.groq.com/openai/v1',
    keyHint: 'gsk_…',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    mode: 'api',
    url: 'https://api.mistral.ai/v1',
    keyHint: '…',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    mode: 'api',
    url: 'https://integrate.api.nvidia.com/v1',
    keyHint: 'nvapi-…',
  },
  {
    id: 'together',
    label: 'Together AI',
    mode: 'api',
    url: 'https://api.together.xyz/v1',
    keyHint: '…',
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    mode: 'api',
    url: 'https://api.fireworks.ai/inference/v1',
    keyHint: 'fw_…',
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    mode: 'api',
    url: 'https://api.moonshot.ai/v1',
    keyHint: 'sk-…',
  },
  {
    id: 'zhipu',
    label: 'Zhipu (GLM)',
    mode: 'api',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    keyHint: '…',
  },
  {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    mode: 'api',
    url: '',
    keyHint: 'Optional if your endpoint allows it',
  },
];

export function normalizeProviderUrl(url: string | undefined): string {
  return (url || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/^https?:\/\/integrate\.api\.nvidia\.com/i, 'https://integrate.api.nvidia.com')
    .replace(/^\/api\/nvidia/i, 'https://integrate.api.nvidia.com')
    .replace(/^https?:\/\/api\.openai\.com/i, 'https://api.openai.com')
    .replace(/^\/api\/openai/i, 'https://api.openai.com')
    .toLowerCase();
}

export function getProvider(id: string | undefined): ProviderPreset | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function detectProvider(url: string | undefined): ProviderPreset {
  const norm = normalizeProviderUrl(url);
  if (!norm || norm === '/kobold') return getProvider('koboldcpp')!;
  const exact = PROVIDERS.find((p) => p.url && normalizeProviderUrl(p.url) === norm);
  if (exact) return exact;
  // Match known provider host even if the user omitted /v1 or added a subpath.
  const hosted = PROVIDERS.find((p) => {
    if (!p.url) return false;
    try {
      const a = new URL(norm, 'https://local.invalid');
      const b = new URL(p.url, 'https://local.invalid');
      if (a.protocol.startsWith('http') && b.protocol.startsWith('http') && a.host === b.host) {
        return true;
      }
    } catch {
      // ignore malformed URLs
    }
    return false;
  });
  if (hosted && hosted.id !== 'koboldcpp') return hosted;
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(norm);
  if (local) return getProvider('koboldcpp')!;
  return getProvider('custom')!;
}

export function resolveProvider(
  providerId: string | undefined,
  url: string | undefined,
): ProviderPreset {
  const byId = getProvider(providerId);
  if (byId) return byId;
  return detectProvider(url);
}

export function inferMode(url: string | undefined): ApiMode {
  return detectProvider(url).mode;
}
