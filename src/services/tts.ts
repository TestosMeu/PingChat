import { sanitizeUtf8 } from './kobold';

export interface VoiceOption {
  id: string;
  label: string;
}

export const EDGE_NEURAL_VOICES: VoiceOption[] = [
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma (US · Warm & Natural)' },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava (US · Expressive)' },
  { id: 'en-US-AriaNeural', label: 'Aria (US · Friendly)' },
  { id: 'en-US-JennyNeural', label: 'Jenny (US · Casual)' },
  { id: 'en-US-AnaNeural', label: 'Ana (US · Youthful & Playful)' },
  { id: 'en-US-MichelleNeural', label: 'Michelle (US · Smooth)' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia (UK · Bright)' },
  { id: 'en-GB-LibbyNeural', label: 'Libby (UK · Lively)' },
  { id: 'en-AU-NatashaNeural', label: 'Natasha (AU · Warm)' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew (US · Natural Male)' },
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian (US · Casual Male)' },
  { id: 'en-US-GuyNeural', label: 'Guy (US · Friendly Male)' },
  { id: 'en-US-ChristopherNeural', label: 'Christopher (US · Deep Male)' },
  { id: 'en-GB-RyanNeural', label: 'Ryan (UK · Male)' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 Xiaoxiao (中文 · 温暖自然女声)' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 Xiaoyi (中文 · 活泼少女声)' },
  { id: 'zh-CN-YunxiNeural', label: '云希 Yunxi (中文 · 阳光男声)' },
  { id: 'zh-CN-YunyangNeural', label: '云扬 Yunyang (中文 · 沉稳男声)' },
  { id: 'ja-JP-NanamiNeural', label: 'Nanami (日本語 · Natural Female)' },
  { id: 'ja-JP-KeitaNeural', label: 'Keita (日本語 · Natural Male)' },
];

export const DEFAULT_EDGE_VOICE = 'en-US-AvaMultilingualNeural';

const audioCache = new Map<string, string>();
let currentAudio: HTMLAudioElement | null = null;
let currentEndCallback: (() => void) | null = null;

function cleanTextForSpeech(text: string): string {
  return sanitizeUtf8(text)
    .replace(/\*[^*]+\*/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function stopVoiceAudio(): void {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (currentEndCallback) {
    const cb = currentEndCallback;
    currentEndCallback = null;
    cb();
  }
}

export async function playNeuralVoice(params: {
  customTtsUrl?: string;
  text: string;
  voice?: string;
  speed?: number;
  pitch?: number;
  cacheKey?: string;
  onLoading?: () => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}): Promise<void> {
  const {
    customTtsUrl,
    text,
    voice,
    speed,
    pitch,
    cacheKey,
    onLoading,
    onStart,
    onEnd,
    onError,
  } = params;
  stopVoiceAudio();

  const spokenText = cleanTextForSpeech(text) || sanitizeUtf8(text);
  const chosenVoice = voice?.trim() || DEFAULT_EDGE_VOICE;
  const chosenSpeed = speed ?? 1.0;
  const chosenPitch = pitch ?? 1.0;
  const useCustomOpenAiTts = Boolean(customTtsUrl && customTtsUrl.trim());
  const key =
    cacheKey ||
    `${useCustomOpenAiTts ? customTtsUrl : 'edge'}|${chosenVoice}|${chosenSpeed}|${chosenPitch}|${spokenText}`;

  try {
    let audioUrl = audioCache.get(key);

    if (!audioUrl) {
      onLoading?.();

      let res: Response;
      if (useCustomOpenAiTts) {
        const base = customTtsUrl!.trim().replace(/\/+$/, '');
        res = await fetch(`${base}/v1/audio/speech`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'kokoro',
            input: spokenText,
            voice: chosenVoice,
            speed: chosenSpeed,
            response_format: 'wav',
          }),
        });
      } else {
        // Default: built-in Microsoft Edge Neural TTS via Vite local middleware (/api/tts)
        res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: spokenText,
            voice: chosenVoice.includes('-') ? chosenVoice : DEFAULT_EDGE_VOICE,
            rate: chosenSpeed,
            pitch: chosenPitch,
          }),
        });
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`TTS error (${res.status}): ${errBody || res.statusText}`);
      }

      const blob = await res.blob();
      if (blob.size < 100) {
        throw new Error('TTS server returned empty audio.');
      }
      audioUrl = URL.createObjectURL(blob);
      audioCache.set(key, audioUrl);
    }

    const audio = new Audio(audioUrl);
    currentAudio = audio;
    currentEndCallback = onEnd || null;

    audio.onended = () => {
      if (currentAudio === audio) {
        currentAudio = null;
        currentEndCallback = null;
      }
      onEnd?.();
    };

    audio.onerror = () => {
      if (currentAudio === audio) {
        currentAudio = null;
        currentEndCallback = null;
      }
      onEnd?.();
      onError?.('Failed to play voice audio.');
    };

    onStart?.();
    await audio.play();
  } catch (err) {
    onEnd?.();
    onError?.((err as Error)?.message || 'Failed to synthesize voice audio.');
  }
}
