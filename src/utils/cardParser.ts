import type { CharacterCard } from '../types';
import { createId } from './id';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function extractPngTextChunks(buffer: ArrayBuffer): Record<string, string> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const chunks: Record<string, string> = {};

  if (bytes.length < 8) return chunks;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('Not a valid PNG file.');
    }
  }

  let offset = 8;
  const ascii = new TextDecoder('latin1');

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = ascii.decode(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd > bytes.length) break;

    if (type === 'tEXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunkBytes.indexOf(0);
      if (nullIdx > 0) {
        const keyword = ascii.decode(chunkBytes.subarray(0, nullIdx));
        const text = ascii.decode(chunkBytes.subarray(nullIdx + 1));
        chunks[keyword.toLowerCase()] = text;
      }
    } else if (type === 'iTXt') {
      const chunkBytes = bytes.subarray(dataStart, dataEnd);
      const nullIdx = chunkBytes.indexOf(0);
      if (nullIdx > 0) {
        const keyword = ascii.decode(chunkBytes.subarray(0, nullIdx));
        const compressionFlag = chunkBytes[nullIdx + 1];
        if (compressionFlag === 0) {
          // Skip compressionFlag(1), compressionMethod(1), languageTag + 0, translatedKeyword + 0
          let p = nullIdx + 3;
          while (p < chunkBytes.length && chunkBytes[p] !== 0) p++;
          p++; // past language null
          while (p < chunkBytes.length && chunkBytes[p] !== 0) p++;
          p++; // past translated keyword null
          if (p < chunkBytes.length) {
            const text = new TextDecoder('utf-8').decode(chunkBytes.subarray(p));
            chunks[keyword.toLowerCase()] = text;
          }
        }
      }
    }

    offset = dataEnd + 4; // skip CRC
    if (type === 'IEND') break;
  }

  return chunks;
}

export async function resizeImageToDataUrl(
  blob: Blob,
  maxSize = 256,
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png' = 'image/webp',
  quality = 0.84,
): Promise<string> {
  // Preserve animated GIFs directly if reasonably small (< 900KB)
  if (blob.type === 'image/gif' && blob.size < 900_000) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read GIF'));
      reader.readAsDataURL(blob);
    });
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL(mimeType, quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image'));
    };
    img.src = url;
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeRawCard(raw: any, avatar?: string): CharacterCard {
  const src = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
  const now = Date.now();
  const name = typeof src?.name === 'string' && src.name.trim() ? src.name.trim() : 'Unnamed Contact';

  return {
    id: createId('char'),
    name,
    alias: typeof src?.alias === 'string' ? src.alias : '',
    avatar: avatar || (typeof src?.avatar === 'string' ? src.avatar : undefined),
    description: typeof src?.description === 'string' ? src.description : '',
    personality: typeof src?.personality === 'string' ? src.personality : '',
    scenario: typeof src?.scenario === 'string' ? src.scenario : '',
    first_mes: typeof src?.first_mes === 'string' ? src.first_mes : '',
    mes_example: typeof src?.mes_example === 'string' ? src.mes_example : '',
    system_prompt: typeof src?.system_prompt === 'string' ? src.system_prompt : '',
    post_history_instructions:
      typeof src?.post_history_instructions === 'string' ? src.post_history_instructions : '',
    creator_notes: typeof src?.creator_notes === 'string' ? src.creator_notes : '',
    tags: Array.isArray(src?.tags) ? src.tags.filter((t: unknown): t is string => typeof t === 'string') : [],
    textingNotes: '',
    createdAt: now,
    updatedAt: now,
  };
}

export async function parseCharacterCardFile(file: File): Promise<CharacterCard> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.json') || file.type === 'application/json') {
    const text = await file.text();
    const json = JSON.parse(text);
    return normalizeRawCard(json);
  }

  if (lower.endsWith('.png') || file.type === 'image/png') {
    const buffer = await file.arrayBuffer();
    const chunks = extractPngTextChunks(buffer);
    const payload = chunks['ccv3'] || chunks['chara'];
    if (!payload) {
      throw new Error('No SillyTavern character metadata (ccv3 or chara) found in this PNG.');
    }
    const jsonText = decodeBase64Utf8(payload);
    const json = JSON.parse(jsonText);
    const avatar = await resizeImageToDataUrl(file, 256).catch(() => undefined);
    return normalizeRawCard(json, avatar);
  }

  throw new Error('Unsupported file format. Please select a SillyTavern .png or .json character card.');
}
