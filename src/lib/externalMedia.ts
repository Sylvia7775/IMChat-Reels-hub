export type ExternalMediaProvider =
  | 'youtube'
  | 'gdrive'
  | 'dropbox'
  | 'direct_video'
  | 'direct_image'
  | 'unknown';

export interface ParsedExternalMedia {
  provider: ExternalMediaProvider;
  label: string;
  playableUrl: string;
  embedUrl: string | null;
  thumbnailUrl: string;
  mediaType: 'video' | 'photo';
  isEmbed: boolean;
  videoId?: string;
}

const YT_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;
const GDRIVE_ID_RE = /^[a-zA-Z0-9_-]{10,120}$/;

function safeParseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const parsed = safeParseHttpUrl(rawUrl);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return YT_ID_RE.test(id) ? id : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts' && parts[1] && YT_ID_RE.test(parts[1])) {
      return parts[1];
    }
    if (parts[0] === 'embed' && parts[1] && YT_ID_RE.test(parts[1])) {
      return parts[1];
    }
    if (parts[0] === 'live' && parts[1] && YT_ID_RE.test(parts[1])) {
      return parts[1];
    }
    const vParam = parsed.searchParams.get('v') || '';
    if (YT_ID_RE.test(vParam)) {
      return vParam;
    }
  }

  return null;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const parsed = safeParseHttpUrl(rawUrl);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'drive.google.com') return null;

  const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (fileMatch && GDRIVE_ID_RE.test(fileMatch[1])) {
    return fileMatch[1];
  }
  const idParam = parsed.searchParams.get('id') || '';
  if (GDRIVE_ID_RE.test(idParam)) {
    return idParam;
  }
  return null;
}

export function normalizeDropboxStreamUrl(rawUrl: string): string | null {
  const parsed = safeParseHttpUrl(rawUrl);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  if (host === 'dl.dropboxusercontent.com') {
    parsed.protocol = 'https:';
    return parsed.toString();
  }

  if (host === 'dropbox.com') {
    parsed.protocol = 'https:';
    parsed.hostname = 'www.dropbox.com';
    parsed.searchParams.delete('dl');
    parsed.searchParams.set('raw', '1');
    return parsed.toString();
  }

  return null;
}

export function buildYouTubeEmbedUrl(videoId: string, opts?: { muted?: boolean }): string {
  const mute = opts?.muted === false ? '0' : '1';
  const params = new URLSearchParams({
    autoplay: '1',
    mute,
    loop: '1',
    playlist: videoId,
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
  });
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

export function parseExternalMediaUrl(rawUrl: string): ParsedExternalMedia | null {
  const trimmed = rawUrl.trim();
  const parsed = safeParseHttpUrl(trimmed);
  if (!parsed) return null;

  // 1. YouTube Shorts / YouTube Video
  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    return {
      provider: 'youtube',
      label: 'YouTube Shorts',
      playableUrl: `https://www.youtube.com/embed/${ytId}`,
      embedUrl: buildYouTubeEmbedUrl(ytId, { muted: true }),
      thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      mediaType: 'video',
      isEmbed: true,
      videoId: ytId,
    };
  }

  // 2. Google Drive Video
  const driveId = extractGoogleDriveFileId(trimmed);
  if (driveId) {
    const previewUrl = `https://drive.google.com/file/d/${driveId}/preview`;
    return {
      provider: 'gdrive',
      label: 'Google Drive',
      playableUrl: previewUrl,
      embedUrl: previewUrl,
      thumbnailUrl: `https://drive.google.com/thumbnail?id=${driveId}&sz=w640`,
      mediaType: 'video',
      isEmbed: true,
      videoId: driveId,
    };
  }

  // 3. Dropbox Video
  const dropboxUrl = normalizeDropboxStreamUrl(trimmed);
  if (dropboxUrl) {
    return {
      provider: 'dropbox',
      label: 'Dropbox',
      playableUrl: dropboxUrl,
      embedUrl: null,
      thumbnailUrl: '',
      mediaType: 'video',
      isEmbed: false,
    };
  }

  // 4. Direct video / image URLs
  if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(parsed.pathname)) {
    return {
      provider: 'direct_video',
      label: 'Direct Video',
      playableUrl: parsed.toString(),
      embedUrl: null,
      thumbnailUrl: '',
      mediaType: 'video',
      isEmbed: false,
    };
  }

  if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(parsed.pathname)) {
    return {
      provider: 'direct_image',
      label: 'Image',
      playableUrl: parsed.toString(),
      embedUrl: null,
      thumbnailUrl: parsed.toString(),
      mediaType: 'photo',
      isEmbed: false,
    };
  }

  return null;
}
