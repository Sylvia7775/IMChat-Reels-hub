import { apiUrl, parseJsonResponse } from './api';
import { auth } from './firebase';
import { uploadToImageKit } from './reelStorage';

export interface AppSticker {
  id: string;
  label: string;
  url?: string;
  emoji?: string;
  animated?: boolean;
  createdAt?: string;
  isDefault?: boolean;
}

export const ANIMATED_EMOJIS: string[] = [
  '😍', '🔥', '😂', '❤️', '🥳', '🤩',
  '🥰', '😭', '👏', '💯', '✨', '🎉',
  '😎', '😘', '🤗', '🫶', '💥', '🎶',
  '💜', '👑', '⚡', '🌟', '🙌', '💖',
];

export const DEFAULT_ANIMATED_STICKERS: AppSticker[] = [
  { id: 'def_love', label: 'Heart Eyes', emoji: '😍', animated: true, isDefault: true },
  { id: 'def_fire', label: 'On Fire', emoji: '🔥', animated: true, isDefault: true },
  { id: 'def_party', label: 'Celebrate', emoji: '🥳', animated: true, isDefault: true },
  { id: 'def_heart', label: 'Big Love', emoji: '❤️', animated: true, isDefault: true },
  { id: 'def_laugh', label: 'LOL', emoji: '😂', animated: true, isDefault: true },
  { id: 'def_clap', label: 'Bravo', emoji: '👏', animated: true, isDefault: true },
  { id: 'def_star', label: 'Starstruck', emoji: '🤩', animated: true, isDefault: true },
  { id: 'def_crown', label: 'Legend', emoji: '👑', animated: true, isDefault: true },
];

const LOCAL_STICKERS_KEY = 'imchat_custom_stickers_v1';

function readLocalStickers(): AppSticker[] {
  try {
    const raw = localStorage.getItem(LOCAL_STICKERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is AppSticker =>
        Boolean(s && typeof s === 'object' && typeof (s as AppSticker).id === 'string')
    );
  } catch {
    return [];
  }
}

function writeLocalStickers(items: AppSticker[]): void {
  try {
    localStorage.setItem(LOCAL_STICKERS_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore storage errors
  }
}

export async function fetchAppStickers(): Promise<AppSticker[]> {
  let custom: AppSticker[] = readLocalStickers();
  try {
    const res = await fetch(apiUrl('/api/stickers'));
    if (res.ok) {
      const data = await parseJsonResponse<{ stickers?: AppSticker[] }>(res);
      if (Array.isArray(data.stickers)) {
        const mergedMap = new Map<string, AppSticker>();
        for (const s of [...data.stickers, ...custom]) {
          if (s?.id && (s.url || s.emoji)) {
            mergedMap.set(s.id, s);
          }
        }
        custom = Array.from(mergedMap.values());
        writeLocalStickers(custom);
      }
    }
  } catch {
    // Keep locally cached stickers if server is unreachable
  }
  return [...custom, ...DEFAULT_ANIMATED_STICKERS];
}

async function compressStickerToDataUrl(file: File): Promise<string> {
  if (file.type === 'image/gif') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read GIF sticker.'));
      reader.readAsDataURL(file);
    });
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxSize = 320;
      const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Could not process sticker image.'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png', 0.92));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load sticker image.'));
    };
    img.src = url;
  });
}

export async function uploadAdminSticker(
  file: File,
  label: string
): Promise<AppSticker> {
  const allowed = new Set(['image/png', 'image/webp', 'image/gif', 'image/jpeg']);
  const mimeType = allowed.has(file.type) ? file.type : 'image/png';
  if (file.size === 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('Sticker must be between 1 byte and 5 MB (PNG, WebP, GIF, or JPG).');
  }

  let stickerUrl = '';
  // 1. Default provider: ImageKit.io
  try {
    const ik = await uploadToImageKit(file, `sticker_${file.name}`, mimeType, 'stickers');
    stickerUrl = ik.url;
  } catch {
    // 2. Fallback: local /api/uploads
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch(apiUrl('/api/uploads'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: `sticker_${file.name}`, mimeType, base64 }),
      });
      const data = await parseJsonResponse<{ url?: string }>(res);
      if (res.ok && data.url) {
        stickerUrl = data.url.startsWith('/api/') ? apiUrl(data.url) : data.url;
      }
    } catch {
      // ignore and fall back to compact PNG/GIF data URL
    }
  }

  if (!stickerUrl) {
    stickerUrl = await compressStickerToDataUrl(file);
  }

  const cleanLabel = label.trim().slice(0, 40) || file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Sticker';

  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  let saved: AppSticker = {
    id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    label: cleanLabel,
    url: stickerUrl,
    animated: file.type === 'image/gif' || file.type === 'image/webp',
    createdAt: new Date().toISOString(),
  };

  if (idToken && !stickerUrl.startsWith('data:')) {
    try {
      const res = await fetch(apiUrl('/api/stickers'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          label: cleanLabel,
          url: stickerUrl,
          animated: saved.animated,
        }),
      });
      if (res.ok) {
        const data = await parseJsonResponse<{ sticker?: AppSticker }>(res);
        if (data.sticker) {
          saved = data.sticker;
        }
      }
    } catch {
      // Keep locally saved sticker so admin flow succeeds immediately
    }
  }

  const nextLocal = [saved, ...readLocalStickers().filter((s) => s.id !== saved.id)];
  writeLocalStickers(nextLocal);
  return saved;
}

export async function deleteAdminSticker(stickerId: string): Promise<void> {
  const idToken = await auth.currentUser?.getIdToken().catch(() => null);
  if (idToken) {
    try {
      await fetch(apiUrl(`/api/stickers/${encodeURIComponent(stickerId)}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
    } catch {
      // continue clearing locally
    }
  }
  const nextLocal = readLocalStickers().filter((s) => s.id !== stickerId);
  writeLocalStickers(nextLocal);
}
