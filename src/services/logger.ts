export type RequestLogStatus = 'success' | 'error';

export interface RequestLogEntry {
  id: string;
  timestamp: number;
  operation: string;
  model?: string;
  status: RequestLogStatus;
  detail?: string;
}

const STORAGE_KEY = 'pingchat-request-logs-v1';
const MAX_ENTRIES = 150;
const listeners = new Set<() => void>();
let sequence = 0;

function isLogEntry(value: unknown): value is RequestLogEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<RequestLogEntry>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.timestamp === 'number' &&
    typeof entry.operation === 'string' &&
    (entry.status === 'success' || entry.status === 'error')
  );
}

function loadLogs(): RequestLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isLogEntry).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

let entries: RequestLogEntry[] = loadLogs();

function persist() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or restricted-mode failures.
  }
}

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors.
    }
  });
}

export function sanitizeLogMessage(input: unknown, maxLength = 240): string {
  let text =
    input instanceof Error
      ? input.message
      : typeof input === 'string'
        ? input
        : String(input ?? 'Unknown error');
  text = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{6,}|xai-[A-Za-z0-9_-]{6,}|gsk_[A-Za-z0-9_-]{6,}|AIza[A-Za-z0-9_-]{6,}|nvapi-[A-Za-z0-9_-]{6,}|fw_[A-Za-z0-9_-]{6,})\b/g,
      '[redacted]',
    );
  if (text.length > maxLength) text = `${text.slice(0, maxLength - 1)}…`;
  return text || 'Unknown error';
}

export function addRequestLog(input: {
  operation: string;
  model?: string;
  status: RequestLogStatus;
  detail?: string;
}) {
  sequence += 1;
  const entry: RequestLogEntry = {
    id: `${Date.now()}-${sequence}`,
    timestamp: Date.now(),
    operation: input.operation,
    model: input.model?.trim() || undefined,
    status: input.status,
    detail: input.detail ? sanitizeLogMessage(input.detail) : undefined,
  };
  entries = [entry, ...entries].slice(0, MAX_ENTRIES);
  persist();
  notify();
  return entry;
}

export function getRequestLogs(): RequestLogEntry[] {
  return entries;
}

export function clearRequestLogs() {
  entries = [];
  persist();
  notify();
}

export function subscribeRequestLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
