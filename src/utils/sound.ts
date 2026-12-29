let audioCtx: AudioContext | null = null;
let lastTickAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio(): void {
  getAudioContext();
}

/**
 * Plays a soft, subtle phone/keyboard typing tick using Web Audio API.
 * Throttled so rapid token streams sound like natural human typing.
 */
export function playTypingTick(minIntervalMs = 82): void {
  const now = performance.now();
  if (now - lastTickAt < minIntervalMs) return;
  lastTickAt = now;

  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const t = ctx.currentTime;

  // Short soft filtered click (phone tap feel)
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = 'triangle';
  // Slight random pitch jitter for organic feel
  const baseFreq = 950 + Math.random() * 480;
  osc.frequency.setValueAtTime(baseFreq, t);
  osc.frequency.exponentialRampToValueAtTime(260, t + 0.022);

  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1400 + Math.random() * 400, t);
  filter.Q.setValueAtTime(1.4, t);

  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(0.045, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(t);
  osc.stop(t + 0.03);
}

/**
 * Plays a gentle two-tone WeChat-style message received chime.
 */
export function playNotificationChime(): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const t = ctx.currentTime;
  const notes = [880, 1174.66]; // A5 -> D6 soft harmonic chime

  notes.forEach((freq, idx) => {
    const start = t + idx * 0.085;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.07, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.24);
  });
}

export function requestBrowserNotificationPermission(): void {
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

export function sendBrowserNotification(title: string, body: string, onClick?: () => void): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  try {
    const n = new Notification(title, { body, icon: '/icon.svg' });
    if (onClick) {
      n.onclick = () => {
        window.focus();
        onClick();
        n.close();
      };
    }
  } catch {
    // Ignore on mobile browsers that restrict direct Notification constructor
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

export function stopVoiceMessage(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
}

export function speakVoiceMessage(params: {
  text: string;
  voiceName?: string;
  pitch?: number;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
}): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(params.text);
  const voices = synth.getVoices();

  if (params.voiceName) {
    const match = voices.find((v) => v.name === params.voiceName);
    if (match) utterance.voice = match;
  } else {
    // Default to a natural English voice since RP cards/chats are in English
    const enVoice =
      voices.find((v) => /^en[-_]/i.test(v.lang) && /natural|google|aria|jenny|samantha/i.test(v.name)) ||
      voices.find((v) => /^en[-_]/i.test(v.lang));
    if (enVoice) utterance.voice = enVoice;
  }

  utterance.lang = utterance.voice?.lang || 'en-US';
  utterance.pitch = params.pitch ?? 1.0;
  utterance.rate = params.rate ?? 1.03;

  utterance.onstart = () => params.onStart?.();
  utterance.onend = () => params.onEnd?.();
  utterance.onerror = () => params.onEnd?.();

  synth.speak(utterance);
  return true;
}
