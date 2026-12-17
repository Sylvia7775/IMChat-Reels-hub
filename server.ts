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

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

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

const imchatMessages: WeedchatMessage[] = [
  {
    id: 'wc_seed_1',
    channel: '#general',
    senderHandle: '@jenny_wilson',
    senderName: 'Jenny Wilson',
    text: 'Just dropped the backstage festival reel — check it out in VelvetReel!',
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

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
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
          'X-VelvetReel-Bridge': 'imchat-v1',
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
          note: `Delivered to WeedChat (${res.status})`,
        };
      }
      if (res.status !== 404 && res.status !== 405) {
        return {
          delivered: false,
          endpointTried: endpoint,
          statusCode: res.status,
          note: `WeedChat responded with HTTP ${res.status}`,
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'imchat-reels' });
  });

  // Upload user video or image locally for playback
  app.post('/api/uploads', (req, res) => {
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

      const safeStem = (fileName || 'reel')
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32) || 'reel';
      const uniqueName = `${safeStem}_${crypto.randomUUID().slice(0, 8)}.${allowedMimeExt[mimeType]}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, uniqueName), buffer);

      res.json({
        url: `/api/uploads/${uniqueName}`,
        mediaType: mimeType.startsWith('video/') ? 'video' : 'photo',
        bytes: buffer.length,
      });
    } catch (err) {
      console.error('Upload error:', err);
      res.status(500).json({ error: 'Failed to store uploaded media.' });
    }
  });

  app.get('/api/uploads/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!/^[a-zA-Z0-9_.-]+$/.test(safeName)) {
      res.status(400).end();
      return;
    }
    const filePath = path.join(UPLOADS_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(filePath);
  });

  // Ping an external WeedChat ("imchat") URL
  app.post('/api/weedchat/ping', async (req, res) => {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ ok: false, error: 'Please enter a valid WeedChat (imchat) URL.' });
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
        message: `Could not reach ${parsed.host}. Check that your WeedChat app is running and shared.`,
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
    const cleanHandle = (senderHandle || '@creator').trim().slice(0, 40) || '@creator';
    const cleanName = (senderName || 'Creator').trim().slice(0, 60) || 'Creator';
    const cleanText = (text || '').trim().slice(0, 300);

    if (!cleanText && !videoCard) {
      res.status(400).json({ error: 'Provide a message or video to share.' });
      return;
    }

    let relayResult = {
      delivered: false,
      endpointTried: '',
      note: 'Saved in local WeedChat bridge room',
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
    console.log(`VelvetReel server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
