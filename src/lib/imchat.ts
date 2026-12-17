export const DEFAULT_IMCHAT_URL = 'https://imchat.im';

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
