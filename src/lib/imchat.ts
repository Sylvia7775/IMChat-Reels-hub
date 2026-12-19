export const DEFAULT_IMCHAT_URL = 'https://www.imchat.im';
export const IMCHAT_SHORT_URL = 'https://imchat.im';
export const IMCHAT_AISTUDIO_URL =
  'https://aistudio.google.com/apps/40ba1d3f-3721-4e80-82b0-a0232b762e35';
export const IMCHAT_REELS_URL =
  'https://ais-pre-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app';

export const TRUSTED_IMCHAT_ORIGINS = [
  'https://www.imchat.im',
  'https://imchat.im',
  'https://aistudio.google.com',
  'https://im-chat-reels-hub.vercel.app',
  'https://ais-pre-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app',
  'https://ais-dev-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app',
];

export function isTrustedImchatOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (TRUSTED_IMCHAT_ORIGINS.includes(parsed.origin)) return true;
    return parsed.hostname === 'imchat.im' || parsed.hostname.endsWith('.imchat.im');
  } catch {
    return false;
  }
}

export function sanitizeMediaUrl(rawUrl?: unknown): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function buildImchatMessageUrl(options: {
  baseUrl?: string;
  recipientHandle?: string;
  recipientName?: string;
  videoTitle?: string;
  videoId?: string;
  text?: string;
}): string {
  const rawBase = (options.baseUrl || DEFAULT_IMCHAT_URL).trim() || DEFAULT_IMCHAT_URL;
  let target: URL;
  try {
    target = new URL(rawBase);
  } catch {
    target = new URL(DEFAULT_IMCHAT_URL);
  }

  if (target.hostname.endsWith('imchat.im') && (target.pathname === '/' || !target.pathname)) {
    target.pathname = '/message';
  }

  if (options.recipientHandle) {
    target.searchParams.set('to', options.recipientHandle.replace(/^@/, ''));
  }
  if (options.recipientName) {
    target.searchParams.set('name', options.recipientName);
  }
  if (options.videoId) {
    target.searchParams.set('reel', options.videoId);
  }
  if (options.videoTitle) {
    target.searchParams.set('title', options.videoTitle);
  }

  const fallbackText = options.videoTitle
    ? `Hey ${options.recipientName || options.recipientHandle || ''}, saw "${options.videoTitle}" on imchat reels!`
    : options.recipientName || options.recipientHandle
      ? `Hey ${options.recipientName || options.recipientHandle}!`
      : 'Hey from imchat reels!';

  target.searchParams.set('text', (options.text || fallbackText).trim());
  target.searchParams.set('source', 'imchat_reels');

  return target.toString();
}

export function buildImchatProfileUrl(handle?: string, baseUrl?: string): string {
  const rawBase = (baseUrl || DEFAULT_IMCHAT_URL).trim() || DEFAULT_IMCHAT_URL;
  let target: URL;
  try {
    target = new URL(rawBase);
  } catch {
    target = new URL(DEFAULT_IMCHAT_URL);
  }

  const cleanHandle = (handle || 'creator').replace(/^@/, '').trim() || 'creator';
  if (target.hostname.endsWith('imchat.im')) {
    target.pathname = `/@${encodeURIComponent(cleanHandle)}`;
  } else {
    target.searchParams.set('profile', cleanHandle);
  }
  target.searchParams.set('source', 'imchat_signup');
  return target.toString();
}

export function buildImchatEmbeddedAuthUrl(mode: 'login' | 'signup', baseUrl?: string): string {
  const rawBase = (baseUrl || DEFAULT_IMCHAT_URL).trim() || DEFAULT_IMCHAT_URL;
  let target: URL;
  try {
    target = new URL(rawBase);
  } catch {
    target = new URL(DEFAULT_IMCHAT_URL);
  }
  if (target.hostname.endsWith('imchat.im')) {
    target.pathname = mode === 'signup' ? '/signup' : '/login';
  }
  target.searchParams.set('embed', '1');
  target.searchParams.set('source', 'imchat_reels');
  target.searchParams.set('reels_url', IMCHAT_REELS_URL);
  return target.toString();
}
