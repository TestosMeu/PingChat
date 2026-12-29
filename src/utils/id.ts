export function createId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function formatTimeShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatChatListTime(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const diffDays = Math.floor((stripTime(now) - stripTime(d)) / 86_400_000);
  if (diffDays === 0) return formatTimeShort(ts);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDividerTime(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const diffDays = Math.floor((stripTime(now) - stripTime(d)) / 86_400_000);
  const hm = formatTimeShort(ts);
  if (diffDays === 0) return hm;
  if (diffDays === 1) return `Yesterday ${hm}`;
  if (diffDays < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${hm}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${hm}`;
}

function stripTime(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatDurationHuman(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} hour${hrs === 1 ? '' : 's'}`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

export function getCurrentTimeContext(): string {
  const now = new Date();
  const hour = now.getHours();
  let period = 'daytime';
  if (hour >= 5 && hour < 12) period = 'morning';
  else if (hour >= 12 && hour < 18) period = 'afternoon';
  else if (hour >= 18 && hour < 22) period = 'evening';
  else period = 'late night';

  const hm = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  return `${hm} (${period}, ${weekday})`;
}

const MOOD_MAP: Record<string, { emoji: string; label: string; color: string }> = {
  happy: { emoji: '😊', label: 'Happy', color: '#07C160' },
  teasing: { emoji: '😏', label: 'Teasing', color: '#FA9D3B' },
  playful: { emoji: '😜', label: 'Playful', color: '#FA9D3B' },
  affectionate: { emoji: '🥰', label: 'Affectionate', color: '#F472B6' },
  flirty: { emoji: '😘', label: 'Flirty', color: '#F472B6' },
  flustered: { emoji: '😳', label: 'Flustered', color: '#FB7185' },
  shy: { emoji: '🙈', label: 'Shy', color: '#FB7185' },
  excited: { emoji: '✨', label: 'Excited', color: '#FACC15' },
  annoyed: { emoji: '😒', label: 'Annoyed', color: '#FA5151' },
  angry: { emoji: '😠', label: 'Angry', color: '#FA5151' },
  jealous: { emoji: '😤', label: 'Jealous', color: '#F97316' },
  sleepy: { emoji: '😴', label: 'Sleepy', color: '#818CF8' },
  tired: { emoji: '🥱', label: 'Tired', color: '#818CF8' },
  sad: { emoji: '😔', label: 'Sad', color: '#60A5FA' },
  anxious: { emoji: '😬', label: 'Anxious', color: '#A78BFA' },
  curious: { emoji: '🤔', label: 'Curious', color: '#38BDF8' },
  calm: { emoji: '😌', label: 'Calm', color: '#34D399' },
  bored: { emoji: '🫠', label: 'Bored', color: '#94A3B8' },
};

export function getMoodMeta(mood?: string): { emoji: string; label: string; color: string } | null {
  if (!mood || !mood.trim()) return null;
  const key = mood.trim().toLowerCase();
  if (MOOD_MAP[key]) return MOOD_MAP[key];
  for (const [k, meta] of Object.entries(MOOD_MAP)) {
    if (key.includes(k)) return { ...meta, label: mood.trim() };
  }
  return { emoji: '💭', label: mood.trim(), color: '#94A3B8' };
}

export function computeCharacterPresence(char?: {
  presence?: 'online' | 'busy' | 'away';
  statusText?: string;
  mood?: string;
}): 'online' | 'busy' | 'away' {
  if (!char) return 'online';
  if (char.presence) return char.presence;
  const text = `${char.statusText || ''} ${char.mood || ''}`.toLowerCase();
  if (/\b(sleep|asleep|sleeping|nap|bed|offline|away|gone)\b/.test(text)) return 'away';
  if (/\b(work|working|class|study|studying|busy|meeting|driving|shower|gym)\b/.test(text)) {
    return 'busy';
  }
  return 'online';
}

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const AVATAR_PALETTE = [
  '#07C160',
  '#10AEFF',
  '#FA9D3B',
  '#6467F0',
  '#FA5151',
  '#2BAE67',
  '#E67E22',
  '#00B8A9',
];

export function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}
