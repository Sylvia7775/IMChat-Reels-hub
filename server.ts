import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_EMAIL = 'mobilephonesky987@gmail.com';
const FIREBASE_PROJECT_ID = 'gen-lang-client-0292132666';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}
let googleCertCache: CertCache = { certs: {}, expiresAt: 0 };

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < googleCertCache.expiresAt && Object.keys(googleCertCache.certs).length > 0) {
    return googleCertCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Could not fetch Google public signing certificates.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  googleCertCache = {
    certs,
    expiresAt: Date.now() + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdTokenFromHeader(
  authHeader?: string
): Promise<VerifiedFirebaseToken | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const segments = token.split('.');
  if (segments.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = segments;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!signatureValid) return null;

    return {
      uid: payload.sub,
      email: String(payload.email || '').toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function requireAdminMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const verified = await verifyFirebaseIdTokenFromHeader(req.headers.authorization);
  if (!verified || !verified.emailVerified || verified.email !== ADMIN_EMAIL) {
    res.status(403).json({
      error: 'Admin verification failed. Sign in with verified admin account.',
    });
    return;
  }
  (req as express.Request & { adminUser?: VerifiedFirebaseToken }).adminUser = verified;
  next();
}

interface MalwareScanFinding {
  targetId: string;
  targetType: 'upload' | 'reel';
  label: string;
  url: string;
  filename?: string;
  status: 'clean' | 'suspicious' | 'malicious';
  reasons: string[];
  bytes?: number;
  sha256?: string;
}

const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const DANGEROUS_EXT_REGEX =
  /\.(exe|dll|bat|cmd|ps1|sh|vbs|vbe|js|jse|wsf|wsh|msi|msp|apk|jar|scr|pif|com|hta|php|phtml|asp|aspx|jsp|py|rb|pl|cgi|elf|bin)$/i;

function scanBufferForMalware(buffer: Buffer, fileNameHint = ''): {
  status: 'clean' | 'suspicious' | 'malicious';
  reasons: string[];
  sha256: string;
} {
  const reasons: string[] = [];
  let severity: 'clean' | 'suspicious' | 'malicious' = 'clean';
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (DANGEROUS_EXT_REGEX.test(fileNameHint)) {
    severity = 'malicious';
    reasons.push(`Executable or script file extension detected (${path.extname(fileNameHint)})`);
  }

  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    severity = 'malicious';
    reasons.push('Windows PE/MZ executable binary header detected');
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    severity = 'malicious';
    reasons.push('Linux ELF executable binary header detected');
  }
  if (
    buffer.length >= 4 &&
    ((buffer[0] === 0xfe && buffer[1] === 0xed && buffer[2] === 0xfa && buffer[3] === 0xce) ||
      (buffer[0] === 0xcf && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe) ||
      (buffer[0] === 0xca && buffer[1] === 0xfe && buffer[2] === 0xba && buffer[3] === 0xbe))
  ) {
    severity = 'malicious';
    reasons.push('Mach-O / Java class executable header detected');
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    severity = 'malicious';
    reasons.push('ZIP/APK/JAR archive container masquerading as media file');
  }
  if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) {
    severity = 'malicious';
    reasons.push('Shell/interpreter shebang (#!) script header detected');
  }

  // Inspect head and tail UTF-8 slices for EICAR and embedded script/polyglot payloads
  const headText = buffer.subarray(0, Math.min(buffer.length, 65536)).toString('utf8');
  const tailText =
    buffer.length > 65536
      ? buffer.subarray(Math.max(0, buffer.length - 65536)).toString('utf8')
      : '';
  const sampleText = `${headText}\n${tailText}`;

  if (sampleText.includes(EICAR_SIGNATURE)) {
    severity = 'malicious';
    reasons.push('EICAR antivirus malware test signature detected');
  }

  const scriptPatterns: Array<{ regex: RegExp; label: string; level: 'malicious' | 'suspicious' }> = [
    { regex: /<script[\s>]/i, label: 'Embedded <script> tag in media payload', level: 'malicious' },
    { regex: /<\?php/i, label: 'Embedded PHP code block in media payload', level: 'malicious' },
    { regex: /powershell\s+-/i, label: 'PowerShell command payload detected', level: 'malicious' },
    { regex: /cmd\.exe\s+\/c/i, label: 'Windows cmd.exe payload detected', level: 'malicious' },
    { regex: /document\.cookie/i, label: 'Session cookie exfiltration snippet detected', level: 'malicious' },
    { regex: /\bon(?:error|load)\s*=/i, label: 'Inline DOM event handler injection detected', level: 'suspicious' },
    { regex: /\beval\s*\(/i, label: 'Obfuscated eval() execution pattern detected', level: 'suspicious' },
  ];

  for (const pat of scriptPatterns) {
    if (pat.regex.test(sampleText)) {
      if (pat.level === 'malicious') severity = 'malicious';
      else if (severity === 'clean') severity = 'suspicious';
      reasons.push(pat.label);
    }
  }

  return { status: severity, reasons, sha256 };
}

function scanUrlStringForMalware(rawUrl: string): {
  status: 'clean' | 'suspicious' | 'malicious';
  reasons: string[];
} {
  const reasons: string[] = [];
  let severity: 'clean' | 'suspicious' | 'malicious' = 'clean';
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { status: 'suspicious', reasons: ['Empty media URL'] };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html') ||
    lower.startsWith('data:application/')
  ) {
    return { status: 'malicious', reasons: ['Unsafe executable/script URI scheme detected'] };
  }

  if (lower.includes(EICAR_SIGNATURE.toLowerCase())) {
    return { status: 'malicious', reasons: ['EICAR malware pattern in URL'] };
  }

  if (!trimmed.startsWith('/')) {
    const parsed = validateExternalUrl(trimmed);
    if (!parsed) {
      return {
        status: 'suspicious',
        reasons: ['Disallowed protocol or private/internal network host in URL'],
      };
    }
    if (DANGEROUS_EXT_REGEX.test(parsed.pathname)) {
      severity = 'malicious';
      reasons.push(`Executable or script path extension (${path.extname(parsed.pathname)})`);
    }
    if (/[<>'"]/.test(parsed.search) || /<script/i.test(decodeURIComponentSafe(trimmed))) {
      severity = 'malicious';
      reasons.push('Script injection sequence in URL query string');
    }
  } else if (DANGEROUS_EXT_REGEX.test(trimmed.split('?')[0])) {
    severity = 'malicious';
    reasons.push('Dangerous local file extension');
  }

  return { status: severity, reasons };
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const PARTNER_ORIGINS = new Set([
  'https://www.imchat.im',
  'https://imchat.im',
  'https://aistudio.google.com',
  'https://im-chat-reels-hub.vercel.app',
  'https://ais-pre-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app',
  'https://ais-dev-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app',
]);

const IMCHAT_PARTNER_URLS = {
  imchatWeb: 'https://www.imchat.im',
  imchatAiStudio: 'https://aistudio.google.com/apps/40ba1d3f-3721-4e80-82b0-a0232b762e35',
  imchatReels: 'https://ais-pre-yjair4vnv4bq7uo3zq34hv-321081453456.europe-west2.run.app',
};

interface WeedchatMessage {
  id: string;
  channel: string;
  senderHandle: string;
  senderName: string;
  text: string;
  videoCard?: {
    videoId: string;
    title: string;
    authorHandle: string;
    thumbnailUrl?: string;
  };
  relayedToExternal: boolean;
  createdAt: string;
}

interface ImchatAccountRecord {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  profileImage: string;
  bio: string;
  category: string;
  passwordSalt: string;
  passwordHash: string;
  signupSource: 'imchat_reels' | 'imchat_app';
  createdAt: string;
}

interface SyncedUserMediaItem {
  id: string;
  title: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl: string;
  mediaType: 'video' | 'photo';
  durationLabel: string;
  soundTitle: string;
  sourceApp: string;
}

interface SyncedUserProfile {
  uid: string;
  username: string;
  displayName: string;
  profileImage: string;
  videos: SyncedUserMediaItem[];
  updatedAt: string;
}

const imchatMessages: WeedchatMessage[] = [
  {
    id: 'wc_seed_1',
    channel: '#general',
    senderHandle: '@jenny_wilson',
    senderName: 'Jenny Wilson',
    text: 'Just dropped the backstage festival reel — check it out in imchat reels!',
    createdAt: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
    relayedToExternal: false,
  },
  {
    id: 'wc_seed_2',
    channel: '#general',
    senderHandle: '@lisa_blackp',
    senderName: 'Lisa',
    text: 'Going live from soundcheck in 5 mins. Drop song requests here!',
    createdAt: new Date(Date.now() - 1000 * 60 * 6).toISOString(),
    relayedToExternal: false,
  },
];

const imchatAccountsByEmail = new Map<string, ImchatAccountRecord>();
const imchatAccountsByHandle = new Map<string, ImchatAccountRecord>();
const syncedProfileMediaByKey = new Map<string, SyncedUserProfile>();

function isAllowedCorsOrigin(origin?: string): boolean {
  if (!origin) return false;
  if (PARTNER_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'imchat.im' || parsed.hostname.endsWith('.imchat.im'))
    );
  } catch {
    return false;
  }
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function validateExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isBlockedPrivateHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function sanitizePublicOrLocalMediaUrl(rawUrl?: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed.slice(0, 1000);
  }
  const parsed = validateExternalUrl(trimmed);
  return parsed ? parsed.toString().slice(0, 1000) : '';
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const effectiveSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, effectiveSalt, 64).toString('hex');
  return { salt: effectiveSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function signSessionToken(uid: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { uid: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!decoded.uid || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { uid: decoded.uid };
  } catch {
    return null;
  }
}

function extractVideoUrlFromHtml(html: string, baseUrl: URL): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video:secure_url["']/i,
    /<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video["']/i,
    /<video[^>]+src=["']([^"']+)["']/i,
    /<source[^>]+src=["']([^"']+)["']/i,
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match?.[1]) {
      try {
        const resolved = new URL(match[1], baseUrl);
        if (!isBlockedPrivateHost(resolved.hostname)) {
          return resolved.toString();
        }
      } catch {
        // ignore invalid matched URL
      }
    }
  }
  return null;
}

async function saveBufferToUploads(
  buffer: Buffer,
  fileStem: string,
  ext: string
): Promise<string> {
  const safeStem =
    fileStem
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32) || 'reel';
  const uniqueName = `${safeStem}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, uniqueName);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return `/api/uploads/${uniqueName}`;
}

async function fetchMediaToLocalUpload(
  targetUrl: URL,
  titleHint: string,
  depth = 0
): Promise<{
  url: string;
  mediaType: 'video' | 'photo';
  bytes?: number;
  externalFallback?: boolean;
}> {
  if (depth > 2) {
    throw new Error('Too many redirects while resolving media URL.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'imchat-reels-importer/1.0',
        Accept: 'video/*,image/*,application/json,text/html,*/*',
      },
    });

    if (!response.ok) {
      throw new Error(`Remote source responded with HTTP ${response.status}`);
    }

    const finalParsed = validateExternalUrl(response.url || targetUrl.toString());
    if (!finalParsed) {
      throw new Error('Redirected to a disallowed host.');
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const mimeToExt: Record<string, { ext: string; mediaType: 'video' | 'photo' }> = {
      'video/mp4': { ext: 'mp4', mediaType: 'video' },
      'video/webm': { ext: 'webm', mediaType: 'video' },
      'video/quicktime': { ext: 'mov', mediaType: 'video' },
      'image/jpeg': { ext: 'jpg', mediaType: 'photo' },
      'image/png': { ext: 'png', mediaType: 'photo' },
      'image/webp': { ext: 'webp', mediaType: 'photo' },
    };

    const matchedMimeKey = Object.keys(mimeToExt).find((m) => contentType.includes(m));
    const urlExtMatch = finalParsed.pathname.match(/\.(mp4|webm|mov|jpg|jpeg|png|webp)$/i);

    if (matchedMimeKey || contentType.startsWith('video/') || urlExtMatch) {
      const arrayBuf = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length === 0 || buffer.length > 25 * 1024 * 1024) {
        throw new Error('Imported media must be between 1 byte and 25 MB.');
      }

      const scan = scanBufferForMalware(buffer, finalParsed.pathname);
      if (scan.status === 'malicious') {
        throw new Error(`Blocked potentially malicious remote file: ${scan.reasons.join('; ')}`);
      }

      const info = matchedMimeKey
        ? mimeToExt[matchedMimeKey]
        : urlExtMatch
          ? {
              ext: urlExtMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : urlExtMatch[1].toLowerCase(),
              mediaType: ['jpg', 'jpeg', 'png', 'webp'].includes(urlExtMatch[1].toLowerCase())
                ? ('photo' as const)
                : ('video' as const),
            }
          : { ext: 'mp4', mediaType: 'video' as const };

      const localUrl = await saveBufferToUploads(buffer, titleHint || 'imchat_reel', info.ext);
      return { url: localUrl, mediaType: info.mediaType, bytes: buffer.length };
    }

    if (contentType.includes('application/json')) {
      const data = (await response.json()) as Record<string, unknown>;
      const nestedUrl =
        (typeof data.videoUrl === 'string' && data.videoUrl) ||
        (typeof data.mediaUrl === 'string' && data.mediaUrl) ||
        (typeof data.url === 'string' && data.url) ||
        (Array.isArray(data.videos) &&
          data.videos[0] &&
          typeof (data.videos[0] as Record<string, unknown>).videoUrl === 'string' &&
          String((data.videos[0] as Record<string, unknown>).videoUrl));
      if (nestedUrl) {
        const parsedNested = validateExternalUrl(nestedUrl);
        if (parsedNested) {
          return fetchMediaToLocalUpload(parsedNested, titleHint, depth + 1);
        }
      }
      throw new Error('JSON response from URL did not contain a playable videoUrl.');
    }

    if (contentType.includes('text/html')) {
      const html = await response.text();
      const extracted = extractVideoUrlFromHtml(html, finalParsed);
      if (extracted) {
        const parsedExtracted = validateExternalUrl(extracted);
        if (parsedExtracted) {
          return fetchMediaToLocalUpload(parsedExtracted, titleHint, depth + 1);
        }
      }
      throw new Error(
        `No public video stream found on ${finalParsed.host}. Paste a direct video link (.mp4/.webm) or push the video from your connected imchat app.`
      );
    }

    throw new Error('URL does not point to a supported video or image file.');
  } finally {
    clearTimeout(timer);
  }
}

async function relayToWeedchatApp(
  targetUrl: URL,
  payload: Record<string, unknown>
): Promise<{ delivered: boolean; endpointTried: string; statusCode?: number; note: string }> {
  const base = targetUrl.toString().replace(/\/+$/, '');
  const candidateEndpoints =
    targetUrl.pathname && targetUrl.pathname !== '/'
      ? [base]
      : [`${base}/api/messages`, `${base}/api/imchat/messages`, `${base}/api/chat`, base];

  for (const endpoint of candidateEndpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Imchat-Reels-Bridge': 'imchat-v1',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        return {
          delivered: true,
          endpointTried: endpoint,
          statusCode: res.status,
          note: `Delivered to imchat (${res.status})`,
        };
      }
      if (res.status !== 404 && res.status !== 405) {
        return {
          delivered: false,
          endpointTried: endpoint,
          statusCode: res.status,
          note: `imchat responded with HTTP ${res.status}`,
        };
      }
    } catch {
      // Try next endpoint candidate
    }
  }

  return {
    delivered: false,
    endpointTried: candidateEndpoints[0],
    note: 'External app reachable via deep-link; no open POST webhook detected',
  };
}

async function fetchExternalImchatProfile(
  handle: string,
  uid: string
): Promise<SyncedUserProfile | null> {
  const cleanHandle = handle.replace(/^@/, '').trim();
  if (!cleanHandle && !uid) return null;

  const candidates = [
    `https://www.imchat.im/api/profile?handle=${encodeURIComponent(cleanHandle)}&uid=${encodeURIComponent(uid)}`,
    `https://www.imchat.im/api/users/${encodeURIComponent(cleanHandle || uid)}`,
  ];

  for (const endpoint of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) continue;

      const data = (await res.json()) as Record<string, unknown>;
      const profileImage = sanitizePublicOrLocalMediaUrl(
        data.profileImage || data.avatarUrl || data.photoURL || data.avatar
      );
      const rawVideos = Array.isArray(data.videos)
        ? data.videos
        : Array.isArray(data.media)
          ? data.media
          : [];

      const videos: SyncedUserMediaItem[] = rawVideos
        .slice(0, 24)
        .map((item, idx) => {
          const rec = (item || {}) as Record<string, unknown>;
          const vUrl = sanitizePublicOrLocalMediaUrl(rec.videoUrl || rec.mediaUrl || rec.url);
          if (!vUrl) return null;
          return {
            id: String(rec.id || `imchat_vid_${idx}_${Date.now()}`),
            title: String(rec.title || rec.caption || 'imchat Video').slice(0, 160),
            caption: String(rec.caption || '').slice(0, 300),
            videoUrl: vUrl,
            thumbnailUrl: sanitizePublicOrLocalMediaUrl(rec.thumbnailUrl || rec.poster) || vUrl,
            mediaType: rec.mediaType === 'photo' ? ('photo' as const) : ('video' as const),
            durationLabel: String(rec.durationLabel || '0:15').slice(0, 16),
            soundTitle: String(rec.soundTitle || 'imchat Audio').slice(0, 100),
            sourceApp: 'www.imchat.im',
          };
        })
        .filter((v): v is SyncedUserMediaItem => Boolean(v));

      if (profileImage || videos.length > 0) {
        return {
          uid: String(data.uid || uid),
          username: String(data.username || (cleanHandle ? `@${cleanHandle}` : '@creator')),
          displayName: String(data.displayName || data.name || cleanHandle || 'Creator'),
          profileImage,
          videos,
          updatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // ignore unreachable external endpoints cleanly
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  // Partner CORS middleware (strict allowlist, no wildcard)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type,Authorization,X-Recaptcha-Token,X-Requested-With'
      );
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health & partner ecosystem configuration endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'imchat-reels',
      ecosystem: IMCHAT_PARTNER_URLS,
    });
  });

  // ImageKit.io configuration helper (private key stays strictly server-side)
  const getImageKitConfig = () => {
    const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || '').trim();
    const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
    const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
    const rawFolder = (process.env.IMAGEKIT_UPLOAD_FOLDER || '/imchat-reels').trim();
    const safeFolder =
      rawFolder.startsWith('/') && !rawFolder.includes('..') && /^\/[a-zA-Z0-9/_-]+$/.test(rawFolder)
        ? rawFolder.replace(/\/+$/, '') || '/imchat-reels'
        : '/imchat-reels';
    const configured = Boolean(
      privateKey &&
        publicKey &&
        urlEndpoint &&
        !privateKey.startsWith('YOUR_') &&
        !urlEndpoint.includes('your_imagekit_id')
    );
    return { publicKey, privateKey, urlEndpoint, defaultFolder: safeFolder, configured };
  };

  // Report ImageKit.io readiness without exposing secrets
  app.get('/api/imagekit/status', (_req, res) => {
    const cfg = getImageKitConfig();
    res.json({
      configured: cfg.configured,
      urlEndpoint: cfg.configured ? cfg.urlEndpoint : null,
      folder: cfg.defaultFolder,
    });
  });

  // Default cloud video & image upload proxy to ImageKit.io
  app.post('/api/imagekit/upload', async (req, res) => {
    const cfg = getImageKitConfig();
    if (!cfg.configured) {
      res.status(503).json({
        configured: false,
        error: 'ImageKit.io storage is not configured yet.',
      });
      return;
    }

    try {
      const { fileName, mimeType, base64, folder } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64?: string;
        folder?: string;
      };

      const allowedMimeExt: Record<string, string> = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      };

      if (!mimeType || !allowedMimeExt[mimeType]) {
        res.status(400).json({ error: 'Unsupported media type. Use MP4, WebM, MOV, JPG, PNG, or WebP.' });
        return;
      }
      if (!base64 || typeof base64 !== 'string') {
        res.status(400).json({ error: 'Missing media payload.' });
        return;
      }

      const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 24 * 1024 * 1024) {
        res.status(400).json({ error: 'File must be between 1 byte and 24 MB.' });
        return;
      }

      const scan = scanBufferForMalware(buffer, fileName || '');
      if (scan.status === 'malicious') {
        res.status(422).json({
          error: `Upload rejected by malware scanner: ${scan.reasons.join('; ')}`,
        });
        return;
      }

      const safeBaseName = String(fileName || 'reel')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 80) || 'reel';
      const ext = allowedMimeExt[mimeType];
      const finalFileName = safeBaseName.toLowerCase().endsWith(`.${ext}`)
        ? safeBaseName
        : `${safeBaseName.replace(/\.[^.]+$/, '')}.${ext}`;

      let targetFolder = cfg.defaultFolder;
      if (typeof folder === 'string' && folder.trim()) {
        const sub = folder.trim().replace(/^\/+|\/+$/g, '');
        if (/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(sub) && !sub.includes('..')) {
          targetFolder = `${cfg.defaultFolder}/${sub}`;
        }
      }

      const formData = new FormData();
      const blob = new Blob([buffer], { type: mimeType });
      formData.append('file', blob, finalFileName);
      formData.append('fileName', finalFileName);
      formData.append('folder', targetFolder);
      formData.append('useUniqueFileName', 'true');

      const authHeader = `Basic ${Buffer.from(`${cfg.privateKey}:`).toString('base64')}`;
      const ikRes = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
        },
        body: formData,
        signal: AbortSignal.timeout(30000),
      });

      const ikData = (await ikRes.json().catch(() => ({}))) as {
        url?: string;
        thumbnailUrl?: string;
        fileId?: string;
        message?: string;
      };

      if (!ikRes.ok || !ikData.url) {
        console.error('ImageKit upload rejected:', ikRes.status, ikData.message || 'Unknown error');
        res.status(502).json({
          error: 'ImageKit.io upload failed. Check your ImageKit credentials and try again.',
        });
        return;
      }

      const mediaType: 'video' | 'photo' = mimeType.startsWith('video/') ? 'video' : 'photo';
      res.json({
        url: ikData.url,
        thumbnailUrl: ikData.thumbnailUrl || (mediaType === 'photo' ? ikData.url : ''),
        fileId: ikData.fileId || '',
        mediaType,
        provider: 'imagekit',
        bytes: buffer.length,
      });
    } catch (err) {
      console.error('ImageKit upload error:', err);
      res.status(500).json({ error: 'Failed to upload media to ImageKit.io.' });
    }
  });

  // Upload user video or image locally for playback
  app.post('/api/uploads', async (req, res) => {
    try {
      const { fileName, mimeType, base64 } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64?: string;
      };

      const allowedMimeExt: Record<string, string> = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      };

      if (!mimeType || !allowedMimeExt[mimeType]) {
        res.status(400).json({ error: 'Unsupported media type. Use MP4, WebM, MOV, JPG, PNG, or WebP.' });
        return;
      }
      if (!base64 || typeof base64 !== 'string') {
        res.status(400).json({ error: 'Missing media payload.' });
        return;
      }

      const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 25 * 1024 * 1024) {
        res.status(400).json({ error: 'File must be between 1 byte and 25 MB.' });
        return;
      }

      const scan = scanBufferForMalware(buffer, fileName || '');
      if (scan.status === 'malicious') {
        res.status(422).json({
          error: `Upload rejected by malware scanner: ${scan.reasons.join('; ')}`,
        });
        return;
      }

      const localUrl = await saveBufferToUploads(
        buffer,
        fileName || 'reel',
        allowedMimeExt[mimeType]
      );

      res.json({
        url: localUrl,
        mediaType: mimeType.startsWith('video/') ? 'video' : 'photo',
        bytes: buffer.length,
      });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to store uploaded media.' });
    }
  });

  // Import a reel video directly from an imchat / AI Studio / public video URL
  app.post('/api/reels/import-url', async (req, res) => {
    const { url, title } = req.body as { url?: string; title?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'Provide a valid video URL to import.' });
      return;
    }

    const parsed = validateExternalUrl(url);
    if (!parsed) {
      res.status(400).json({
        error: 'URL must be a public http:// or https:// address.',
      });
      return;
    }

    try {
      const imported = await fetchMediaToLocalUpload(parsed, (title || 'imchat_reel').slice(0, 60));
      res.json({
        url: imported.url,
        mediaType: imported.mediaType,
        bytes: imported.bytes || 0,
        sourceOrigin: parsed.origin,
      });
    } catch (err) {
      res.status(422).json({
        error:
          err instanceof Error
            ? err.message
            : 'Could not extract playable video from that URL.',
      });
    }
  });

  app.get('/api/uploads/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!/^[a-zA-Z0-9_.-]+$/.test(safeName)) {
      res.status(400).end();
      return;
    }
    const filePath = path.resolve(UPLOADS_DIR, safeName);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(filePath);
  });

  // App Stickers store (public GET, admin-protected POST/DELETE)
  const STICKERS_DATA_DIR = path.resolve(__dirname, 'data');
  const STICKERS_FILE = path.resolve(STICKERS_DATA_DIR, 'stickers.json');

  interface StoredSticker {
    id: string;
    label: string;
    url: string;
    animated: boolean;
    createdAt: string;
  }

  const readStoredStickers = (): StoredSticker[] => {
    try {
      if (!fs.existsSync(STICKERS_FILE)) return [];
      const raw = fs.readFileSync(STICKERS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as StoredSticker[]) : [];
    } catch {
      return [];
    }
  };

  const writeStoredStickers = (items: StoredSticker[]) => {
    if (!fs.existsSync(STICKERS_DATA_DIR)) {
      fs.mkdirSync(STICKERS_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STICKERS_FILE, JSON.stringify(items.slice(0, 100), null, 2), 'utf8');
  };

  app.get('/api/stickers', (_req, res) => {
    res.json({ stickers: readStoredStickers() });
  });

  app.post('/api/stickers', requireAdminMiddleware, (req, res) => {
    const body = (req.body || {}) as {
      label?: unknown;
      url?: unknown;
      animated?: unknown;
    };
    const safeUrl = sanitizePublicOrLocalMediaUrl(body.url);
    if (!safeUrl || safeUrl.startsWith('javascript:') || safeUrl.startsWith('data:')) {
      res.status(400).json({ error: 'Provide a valid uploaded sticker image URL.' });
      return;
    }
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 40)
        : 'Sticker';
    const nextSticker: StoredSticker = {
      id: `stk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      label,
      url: safeUrl,
      animated: Boolean(body.animated),
      createdAt: new Date().toISOString(),
    };
    const items = [nextSticker, ...readStoredStickers()];
    writeStoredStickers(items);
    res.status(201).json({ sticker: nextSticker });
  });

  app.delete('/api/stickers/:id', requireAdminMiddleware, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(targetId)) {
      res.status(400).json({ error: 'Invalid sticker ID.' });
      return;
    }
    const existing = readStoredStickers();
    const filtered = existing.filter((s) => s.id !== targetId);
    writeStoredStickers(filtered);
    res.json({ ok: true, deleted: existing.length - filtered.length });
  });

  // Embedded imchat Login & Sign Up authentication endpoint (with scrypt + HMAC bearer session)
  app.post('/api/imchat/auth', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const mode = body.mode === 'signup' ? 'signup' : 'login';
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
    const rawDisplayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const rawAvatar = sanitizePublicOrLocalMediaUrl(body.avatarUrl);
    const signupSource = body.signupSource === 'imchat_app' ? 'imchat_app' : 'imchat_reels';

    if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    if (mode === 'signup') {
      if (!rawEmail || !rawEmail.includes('@') || rawEmail.length > 200) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (imchatAccountsByEmail.has(rawEmail)) {
        res.status(409).json({ error: 'An account with this email already exists. Switch to Log in.' });
        return;
      }

      const cleanSlug =
        (rawUsername || rawEmail.split('@')[0] || 'creator')
          .replace(/^@/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_.]/g, '_')
          .slice(0, 32) || 'creator';
      const username = `@${cleanSlug}`;
      if (imchatAccountsByHandle.has(username.toLowerCase())) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }

      const uid = `im_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const { salt, hash } = hashPassword(rawPassword);
      const profileImage =
        rawAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

      const record: ImchatAccountRecord = {
        uid,
        email: rawEmail,
        username,
        displayName: (rawDisplayName || cleanSlug).slice(0, 60),
        profileImage,
        bio: 'Connected creator on imchat & imchat reels.',
        category: 'Creator',
        passwordSalt: salt,
        passwordHash: hash,
        signupSource,
        createdAt: new Date().toISOString(),
      };
      imchatAccountsByEmail.set(rawEmail, record);
      imchatAccountsByHandle.set(username.toLowerCase(), record);

      const token = signSessionToken(uid);
      const redirectTarget = signupSource === 'imchat_app' ? 'imchat_profile' : 'reel_profile';
      res.setHeader(
        'Set-Cookie',
        `imchat_session=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`
      );

      res.json({
        token,
        redirectTarget,
        imchatProfileUrl: `https://www.imchat.im/@${encodeURIComponent(cleanSlug)}?source=imchat_signup`,
        user: {
          uid: record.uid,
          email: record.email,
          username: record.username,
          displayName: record.displayName,
          profileImage: record.profileImage,
          bio: record.bio,
          category: record.category,
          signupSource: record.signupSource,
        },
      });
      return;
    }

    // Login path
    const identifier = (rawEmail || rawUsername).toLowerCase();
    if (!identifier) {
      res.status(400).json({ error: 'Enter your email or @username to log in.' });
      return;
    }
    const normalizedHandle = identifier.startsWith('@') ? identifier : `@${identifier}`;
    const existing =
      imchatAccountsByEmail.get(identifier) || imchatAccountsByHandle.get(normalizedHandle);

    if (!existing || !verifyPassword(rawPassword, existing.passwordSalt, existing.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials. Check your email/username or sign up.' });
      return;
    }

    const token = signSessionToken(existing.uid);
    res.setHeader(
      'Set-Cookie',
      `imchat_session=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=None; Partitioned`
    );
    // Logging in from imchat reels always redirects to her reel profile page
    res.json({
      token,
      redirectTarget: 'reel_profile',
      imchatProfileUrl: `https://www.imchat.im/@${encodeURIComponent(existing.username.replace(/^@/, ''))}`,
      user: {
        uid: existing.uid,
        email: existing.email,
        username: existing.username,
        displayName: existing.displayName,
        profileImage: existing.profileImage,
        bio: existing.bio,
        category: existing.category,
        signupSource: existing.signupSource,
      },
    });
  });

  // Helper to read imchat_session cookie safely without extra dependencies
  const readSessionCookie = (req: express.Request): string => {
    const cookieHeader = req.headers.cookie || '';
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === 'imchat_session') {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return '';
        }
      }
    }
    return '';
  };

  // Verify in-memory imchat bearer or HttpOnly cookie session
  app.get('/api/imchat/session', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearerToken || readSessionCookie(req);
    const verified = token ? verifySessionToken(token) : null;
    if (!verified) {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }
    const found = Array.from(imchatAccountsByEmail.values()).find((a) => a.uid === verified.uid);
    if (!found) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      user: {
        uid: found.uid,
        email: found.email,
        username: found.username,
        displayName: found.displayName,
        profileImage: found.profileImage,
        bio: found.bio,
        category: found.category,
        signupSource: found.signupSource,
      },
    });
  });

  // Clear HttpOnly session cookie on sign out (requires same-origin header check)
  app.post('/api/imchat/logout', (req, res) => {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
    const hasCustomHeader = Boolean(req.headers['x-requested-with']);
    let originMatches = !origin;
    if (origin) {
      try {
        originMatches = new URL(origin).host === host || isAllowedCorsOrigin(origin);
      } catch {
        originMatches = false;
      }
    }
    if (!originMatches && !hasCustomHeader) {
      res.status(403).json({ error: 'Origin rejected.' });
      return;
    }
    res.setHeader(
      'Set-Cookie',
      'imchat_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
    );
    res.json({ ok: true });
  });

  // Fetch user avatar & media videos from imchat app or synced store
  app.get('/api/imchat/profile-media', async (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim().slice(0, 128) : '';
    const handle = typeof req.query.handle === 'string' ? req.query.handle.trim().slice(0, 60) : '';

    const localMatch =
      (uid && syncedProfileMediaByKey.get(uid)) ||
      (handle && syncedProfileMediaByKey.get(handle.toLowerCase())) ||
      null;

    const remoteMatch = await fetchExternalImchatProfile(handle, uid);

    const profileImage = remoteMatch?.profileImage || localMatch?.profileImage || '';
    const videos = [...(remoteMatch?.videos || []), ...(localMatch?.videos || [])];

    res.json({
      uid: remoteMatch?.uid || localMatch?.uid || uid,
      username: remoteMatch?.username || localMatch?.username || handle,
      displayName: remoteMatch?.displayName || localMatch?.displayName || '',
      profileImage,
      videos,
    });
  });

  // Sync/push user avatar & videos from imchat (owner or verified admin only)
  app.post('/api/imchat/sync-media', async (req, res) => {
    const verified = await verifyFirebaseIdTokenFromHeader(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Sign in required to sync profile media.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const uid = typeof body.uid === 'string' ? body.uid.trim().slice(0, 128) : '';
    const username = typeof body.username === 'string' ? body.username.trim().slice(0, 40) : '';
    const displayName =
      typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '';
    const profileImage = sanitizePublicOrLocalMediaUrl(
      body.profileImage || body.avatarUrl || body.photoURL
    );

    if (!uid && !username) {
      res.status(400).json({ error: 'Provide uid or username to sync media.' });
      return;
    }

    const isVerifiedAdmin = verified.emailVerified && verified.email === ADMIN_EMAIL;
    if (!isVerifiedAdmin && uid !== verified.uid) {
      res.status(403).json({
        error: 'Only admins can upload or update another content creator profile.',
      });
      return;
    }

    const rawVideos = Array.isArray(body.videos) ? body.videos : [];
    const videos: SyncedUserMediaItem[] = rawVideos
      .slice(0, 24)
      .map((item, idx) => {
        const rec = (item || {}) as Record<string, unknown>;
        const videoUrl = sanitizePublicOrLocalMediaUrl(rec.videoUrl || rec.mediaUrl || rec.url);
        if (!videoUrl) return null;
        return {
          id: String(rec.id || `synced_${crypto.randomUUID().slice(0, 8)}_${idx}`),
          title: String(rec.title || 'imchat Media').slice(0, 160),
          caption: String(rec.caption || '').slice(0, 300),
          videoUrl,
          thumbnailUrl: sanitizePublicOrLocalMediaUrl(rec.thumbnailUrl) || videoUrl,
          mediaType: rec.mediaType === 'photo' ? ('photo' as const) : ('video' as const),
          durationLabel: String(rec.durationLabel || '0:15').slice(0, 16),
          soundTitle: String(rec.soundTitle || 'imchat Audio').slice(0, 100),
          sourceApp: String(rec.sourceApp || 'imchat').slice(0, 80),
        };
      })
      .filter((v): v is SyncedUserMediaItem => Boolean(v));

    const record: SyncedUserProfile = {
      uid: uid || username,
      username: username || '@creator',
      displayName: displayName || 'Creator',
      profileImage,
      videos,
      updatedAt: new Date().toISOString(),
    };

    if (uid) syncedProfileMediaByKey.set(uid, record);
    if (username) syncedProfileMediaByKey.set(username.toLowerCase(), record);

    res.json({ ok: true, profile: record });
  });

  // Ping an external WeedChat ("imchat") URL
  app.post('/api/weedchat/ping', async (req, res) => {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ ok: false, error: 'Please enter a valid imchat URL.' });
      return;
    }
    const parsed = validateExternalUrl(url);
    if (!parsed) {
      res.status(400).json({
        ok: false,
        error: 'URL must be a public http:// or https:// address.',
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(parsed.toString(), {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);

      res.json({
        ok: response.ok || response.status < 500,
        status: response.status,
        origin: parsed.origin,
        message: response.ok
          ? `Connected to ${parsed.host} (HTTP ${response.status})`
          : `Reached ${parsed.host} (HTTP ${response.status})`,
      });
    } catch {
      res.json({
        ok: false,
        status: 0,
        origin: parsed.origin,
        message: `Could not reach ${parsed.host}. Check that your imchat app is running and shared.`,
      });
    }
  });

  // Get in-app WeedChat / imchat bridge messages
  app.get('/api/weedchat/messages', (req, res) => {
    const channel = typeof req.query.channel === 'string' ? req.query.channel : '';
    const filtered = channel
      ? imchatMessages.filter((m) => m.channel === channel)
      : imchatMessages;
    res.json({ messages: filtered.slice(-60) });
  });

  // Send message or share video card to WeedChat ("imchat")
  app.post('/api/weedchat/share', async (req, res) => {
    const {
      targetUrl,
      channel,
      senderHandle,
      senderName,
      text,
      videoCard,
    } = req.body as {
      targetUrl?: string;
      channel?: string;
      senderHandle?: string;
      senderName?: string;
      text?: string;
      videoCard?: {
        videoId: string;
        title: string;
        authorHandle: string;
        thumbnailUrl?: string;
      };
    };

    const cleanChannel = (channel || '#general').trim().slice(0, 80) || '#general';
    const cleanName = (senderName || '').trim().slice(0, 60) || 'Creator';
    const rawHandle = typeof senderHandle === 'string' ? senderHandle.trim().slice(0, 40) : '';
    const cleanHandle =
      rawHandle && !/^@(guest|guest_creator)$/i.test(rawHandle)
        ? rawHandle
        : senderHandle === ''
          ? ''
          : '@creator';
    const cleanText = (text || '').trim().slice(0, 300);

    if (!cleanText && !videoCard) {
      res.status(400).json({ error: 'Provide a message or video to share.' });
      return;
    }

    let relayResult = {
      delivered: false,
      endpointTried: '',
      note: 'Saved in local imchat bridge room',
    };

    if (targetUrl && targetUrl.trim()) {
      const parsed = validateExternalUrl(targetUrl);
      if (parsed) {
        relayResult = await relayToWeedchatApp(parsed, {
          source: 'imchat_reels',
          channel: cleanChannel,
          senderHandle: cleanHandle,
          senderName: cleanName,
          text: cleanText || `Shared a short video: ${videoCard?.title || 'Reel'}`,
          videoCard: videoCard || null,
          sentAt: new Date().toISOString(),
        });
      }
    }

    const newMsg: WeedchatMessage = {
      id: `wc_${crypto.randomUUID().slice(0, 10)}`,
      channel: cleanChannel,
      senderHandle: cleanHandle,
      senderName: cleanName,
      text: cleanText || `Shared "${videoCard?.title || 'Short Video'}"`,
      videoCard,
      relayedToExternal: relayResult.delivered,
      createdAt: new Date().toISOString(),
    };

    imchatMessages.push(newMsg);
    if (imchatMessages.length > 200) {
      imchatMessages.shift();
    }

    res.json({
      message: newMsg,
      relay: relayResult,
    });
  });

  // Admin: List all uploaded server media files & synced imchat media
  app.get('/api/admin/media', requireAdminMiddleware, (_req, res) => {
    try {
      const fileEntries = fs.existsSync(UPLOADS_DIR)
        ? fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })
        : [];
      const uploads = fileEntries
        .filter((entry) => entry.isFile())
        .map((entry) => {
          const fullPath = path.resolve(UPLOADS_DIR, entry.name);
          const stat = fs.statSync(fullPath);
          const buf = fs.readFileSync(fullPath);
          const scan = scanBufferForMalware(buf, entry.name);
          return {
            filename: entry.name,
            url: `/api/uploads/${entry.name}`,
            bytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
            status: scan.status,
            reasons: scan.reasons,
            sha256: scan.sha256,
          };
        });

      const syncedProfiles = Array.from(syncedProfileMediaByKey.values());
      res.json({
        uploads,
        syncedProfilesCount: syncedProfiles.length,
      });
    } catch (err) {
      console.error('Admin media list error:', err);
      res.status(500).json({ error: 'Failed to enumerate uploaded media.' });
    }
  });

  // Admin: Full malware scan across local server uploads and submitted Firestore reels
  app.post('/api/admin/malware-scan', requireAdminMiddleware, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        reels?: Array<{
          id?: string;
          title?: string;
          authorHandle?: string;
          videoUrl?: string;
          thumbnailUrl?: string;
        }>;
      };

      const findings: MalwareScanFinding[] = [];

      // 1. Scan all files inside UPLOADS_DIR
      const fileEntries = fs.existsSync(UPLOADS_DIR)
        ? fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })
        : [];
      for (const entry of fileEntries) {
        if (!entry.isFile()) continue;
        const fullPath = path.resolve(UPLOADS_DIR, entry.name);
        if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) continue;
        const buf = fs.readFileSync(fullPath);
        const scan = scanBufferForMalware(buf, entry.name);
        findings.push({
          targetId: entry.name,
          targetType: 'upload',
          label: entry.name,
          url: `/api/uploads/${entry.name}`,
          filename: entry.name,
          status: scan.status,
          reasons: scan.reasons,
          bytes: buf.length,
          sha256: scan.sha256,
        });
      }

      // 2. Scan submitted Firestore reel URLs & local file references
      const reels = Array.isArray(body.reels) ? body.reels.slice(0, 200) : [];
      for (const reel of reels) {
        const reelId = String(reel.id || '');
        const videoUrl = String(reel.videoUrl || '');
        const thumbUrl = String(reel.thumbnailUrl || '');
        if (!reelId) continue;

        const reasons: string[] = [];
        let worst: 'clean' | 'suspicious' | 'malicious' = 'clean';

        for (const candidateUrl of [videoUrl, thumbUrl]) {
          if (!candidateUrl) continue;
          const urlScan = scanUrlStringForMalware(candidateUrl);
          if (urlScan.status === 'malicious') worst = 'malicious';
          else if (urlScan.status === 'suspicious' && worst === 'clean') worst = 'suspicious';
          reasons.push(...urlScan.reasons);

          // If this reel points to a local /api/uploads/:filename, include binary scan findings
          if (candidateUrl.startsWith('/api/uploads/')) {
            const safeName = path.basename(candidateUrl.replace('/api/uploads/', '').split('?')[0]);
            if (/^[a-zA-Z0-9_.-]+$/.test(safeName)) {
              const targetPath = path.resolve(UPLOADS_DIR, safeName);
              if (targetPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(targetPath)) {
                const fileScan = scanBufferForMalware(fs.readFileSync(targetPath), safeName);
                if (fileScan.status === 'malicious') worst = 'malicious';
                else if (fileScan.status === 'suspicious' && worst === 'clean') worst = 'suspicious';
                reasons.push(...fileScan.reasons);
              }
            }
          }
        }

        // Optional lightweight header sniff on public external https video URLs
        if (worst === 'clean' && (videoUrl.startsWith('https://') || videoUrl.startsWith('http://'))) {
          const parsed = validateExternalUrl(videoUrl);
          if (parsed) {
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 3000);
              const headRes = await fetch(parsed.toString(), {
                method: 'HEAD',
                signal: controller.signal,
              });
              clearTimeout(timer);
              const ct = (headRes.headers.get('content-type') || '').toLowerCase();
              if (
                ct.includes('application/x-msdownload') ||
                ct.includes('application/x-executable') ||
                ct.includes('application/javascript') ||
                ct.includes('text/javascript') ||
                ct.includes('application/x-sh')
              ) {
                worst = 'malicious';
                reasons.push(`Remote server returned executable Content-Type (${ct})`);
              } else if (ct.includes('text/html') && !parsed.hostname.includes('imchat')) {
                worst = 'suspicious';
                reasons.push(`Remote reel URL returned HTML instead of media stream (${ct})`);
              }
            } catch {
              // ignore timeout/network errors on external probes
            }
          }
        }

        findings.push({
          targetId: reelId,
          targetType: 'reel',
          label: `${String(reel.title || 'Untitled')} (${String(reel.authorHandle || '@creator')})`,
          url: videoUrl,
          filename: videoUrl.startsWith('/api/uploads/')
            ? path.basename(videoUrl.replace('/api/uploads/', '').split('?')[0])
            : undefined,
          status: worst,
          reasons: Array.from(new Set(reasons)),
        });
      }

      const maliciousCount = findings.filter((f) => f.status === 'malicious').length;
      const suspiciousCount = findings.filter((f) => f.status === 'suspicious').length;
      const cleanCount = findings.filter((f) => f.status === 'clean').length;

      res.json({
        scannedAt: new Date().toISOString(),
        summary: {
          totalChecked: findings.length,
          maliciousCount,
          suspiciousCount,
          cleanCount,
        },
        findings,
      });
    } catch (err) {
      console.error('Admin malware scan error:', err);
      res.status(500).json({ error: 'Malware scan failed.' });
    }
  });

  // Admin: Remove infected / unwanted files from UPLOADS_DIR and clear synced media references
  app.post('/api/admin/remove-infected', requireAdminMiddleware, (req, res) => {
    const body = (req.body || {}) as { filenames?: unknown; urls?: unknown };
    const requestedFiles = Array.isArray(body.filenames)
      ? body.filenames.filter((x): x is string => typeof x === 'string')
      : [];
    const requestedUrls = Array.isArray(body.urls)
      ? body.urls.filter((x): x is string => typeof x === 'string')
      : [];

    const candidateNames = new Set<string>(requestedFiles.map((f) => path.basename(f)));
    for (const u of requestedUrls) {
      if (u.startsWith('/api/uploads/')) {
        candidateNames.add(path.basename(u.replace('/api/uploads/', '').split('?')[0]));
      }
    }

    const removedFiles: string[] = [];
    for (const name of candidateNames) {
      if (!/^[a-zA-Z0-9_.-]+$/.test(name)) continue;
      const targetPath = path.resolve(UPLOADS_DIR, name);
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) continue;
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
        fs.unlinkSync(targetPath);
        removedFiles.push(name);
      }
    }

    // Remove matching URLs from synced in-memory imchat media
    const removedUrlSet = new Set([
      ...requestedUrls,
      ...removedFiles.map((f) => `/api/uploads/${f}`),
    ]);
    if (removedUrlSet.size > 0) {
      for (const [key, profile] of syncedProfileMediaByKey.entries()) {
        const filtered = profile.videos.filter((v) => !removedUrlSet.has(v.videoUrl));
        if (filtered.length !== profile.videos.length) {
          syncedProfileMediaByKey.set(key, { ...profile, videos: filtered });
        }
      }
    }

    res.json({
      ok: true,
      removedFiles,
      removedCount: removedFiles.length,
    });
  });

  // Admin: Delete a specific local uploaded media file
  app.delete('/api/admin/uploads/:filename', requireAdminMiddleware, (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!/^[a-zA-Z0-9_.-]+$/.test(safeName)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, safeName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid path.' });
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    fs.unlinkSync(targetPath);
    const removedUrl = `/api/uploads/${safeName}`;
    for (const [key, profile] of syncedProfileMediaByKey.entries()) {
      const filtered = profile.videos.filter((v) => v.videoUrl !== removedUrl);
      if (filtered.length !== profile.videos.length) {
        syncedProfileMediaByKey.set(key, { ...profile, videos: filtered });
      }
    }
    res.json({ ok: true, deleted: safeName });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`imchat reels server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
