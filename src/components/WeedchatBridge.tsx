import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  MessageSquare,
  Send,
  Settings2,
  Smile,
} from 'lucide-react';
import { VideoItem } from '../data/showcase';
import { apiUrl, parseJsonResponse } from '../lib/api';
import {
  DEFAULT_IMCHAT_URL,
  IMCHAT_AISTUDIO_URL,
  buildImchatMessageUrl,
} from '../lib/imchat';
import { AppSticker } from '../lib/stickers';
import { StickerEmojiPicker } from './StickerEmojiPicker';

export interface WeedchatConfig {
  weedchatAppUrl: string;
  weedchatChannel: string;
  weedchatHandle: string;
  autoShareToWeedchat: boolean;
}

export interface WeedchatChatMessage {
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
  stickerUrl?: string;
  stickerLabel?: string;
  relayedToExternal: boolean;
  createdAt: string;
}

interface WeedchatBridgeProps {
  config: WeedchatConfig;
  onSaveConfig: (next: WeedchatConfig) => Promise<void>;
  activeVideo: VideoItem | null;
  pendingShareVideo: VideoItem | null;
  onClearPendingShare: () => void;
  onJumpToVideo: (videoId: string) => void;
  currentUserHandle: string;
  currentUserName: string;
  isGuest?: boolean;
  onRecordShare: (video: VideoItem, message: string, deliveryStatus: 'relayed' | 'queued' | 'deep_link') => Promise<void>;
  onOpenMessages?: () => void;
}

export const WeedchatBridge: React.FC<WeedchatBridgeProps> = ({
  config,
  onSaveConfig,
  activeVideo,
  pendingShareVideo,
  onClearPendingShare,
  onJumpToVideo,
  currentUserHandle,
  currentUserName,
  isGuest = false,
  onRecordShare,
  onOpenMessages,
}) => {
  const [showSettings, setShowSettings] = useState(!config.weedchatAppUrl);
  const [draftUrl, setDraftUrl] = useState(config.weedchatAppUrl);
  const [draftChannel, setDraftChannel] = useState(config.weedchatChannel || '#general');
  const [draftHandle, setDraftHandle] = useState(isGuest ? '' : config.weedchatHandle || currentUserHandle);
  const [pingResult, setPingResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);

  const [messages, setMessages] = useState<WeedchatChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  useEffect(() => {
    setDraftUrl(config.weedchatAppUrl);
    setDraftChannel(config.weedchatChannel || '#general');
    setDraftHandle(isGuest ? '' : config.weedchatHandle || currentUserHandle);
  }, [config, currentUserHandle, isGuest]);

  const loadMessages = async () => {
    try {
      const res = await fetch(apiUrl('/api/weedchat/messages'));
      if (!res.ok) return;
      const data = await parseJsonResponse<{ messages?: WeedchatChatMessage[] }>(res);
      if (data.messages) setMessages(data.messages);
    } catch {
      // ignore transient or static-host API errors
    }
  };

  useEffect(() => {
    void loadMessages();
  }, []);

  const handleTestAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedUrl = draftUrl.trim();
    const nextConfig: WeedchatConfig = {
      weedchatAppUrl: cleanedUrl,
      weedchatChannel: draftChannel.trim() || '#general',
      weedchatHandle: isGuest ? '' : draftHandle.trim() || currentUserHandle,
      autoShareToWeedchat: config.autoShareToWeedchat,
    };

    if (!cleanedUrl) {
      await onSaveConfig(nextConfig);
      setPingResult({ ok: true, message: 'Saved local WeedChat room settings.' });
      setShowSettings(false);
      return;
    }

    setTestingConnection(true);
    setPingResult(null);
    try {
      const res = await fetch(apiUrl('/api/weedchat/ping'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanedUrl }),
      });
      const data = await parseJsonResponse<{ ok: boolean; message?: string; error?: string }>(
        res,
        'The imchat ping API is not available on this host. Settings saved locally.'
      );
      setPingResult({
        ok: Boolean(data.ok),
        message: data.message || data.error || 'Connection tested.',
      });
      await onSaveConfig(nextConfig);
      if (data.ok) {
        setShowSettings(false);
      }
    } catch {
      setPingResult({
        ok: false,
        message: 'Could not verify the URL right now, settings saved locally.',
      });
      await onSaveConfig(nextConfig);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSendToWeedchat = async (attachVideo?: VideoItem | null) => {
    const cleanText = chatText.trim();
    if (!cleanText && !attachVideo) return;

    setSending(true);
    try {
      const res = await fetch(apiUrl('/api/weedchat/share'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: config.weedchatAppUrl,
          channel: config.weedchatChannel || '#general',
          senderHandle: isGuest ? '' : config.weedchatHandle || currentUserHandle,
          senderName: currentUserName,
          text: cleanText || `Check out "${attachVideo?.title}" by ${attachVideo?.authorHandle}`,
          videoCard: attachVideo
            ? {
                videoId: attachVideo.id,
                title: attachVideo.title,
                authorHandle: attachVideo.authorHandle,
                thumbnailUrl: attachVideo.authorAvatar,
              }
            : undefined,
        }),
      });
      const data = await parseJsonResponse<{
        message?: WeedchatChatMessage;
        relay?: { delivered: boolean; note: string };
      }>(
        res,
        'The imchat relay API is not available on this host. Use the Message button to open imchat.im directly.'
      );
      if (data.message) {
        setMessages((prev) => [...prev, data.message!]);
      }
      if (attachVideo) {
        const status = data.relay?.delivered
          ? 'relayed'
          : config.weedchatAppUrl
            ? 'deep_link'
            : 'queued';
        await onRecordShare(
          attachVideo,
          cleanText || `Shared "${attachVideo.title}"`,
          status
        );
        onClearPendingShare();
      }
      setChatText('');
    } finally {
      setSending(false);
    }
  };

  const buildDeepLink = (video: VideoItem | null) => {
    if (!config.weedchatAppUrl) return '';
    try {
      const url = new URL(config.weedchatAppUrl);
      if (video) {
        url.searchParams.set('imchat_channel', config.weedchatChannel || '#general');
        url.searchParams.set('share_title', video.title);
        url.searchParams.set('share_creator', video.authorHandle);
        url.searchParams.set('share_source', window.location.origin);
      }
      return url.toString();
    } catch {
      return '';
    }
  };

  const targetVideo = pendingShareVideo || activeVideo;
  const deepLinkUrl = buildDeepLink(targetVideo);

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#14141B] text-slate-900 dark:text-white">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#9B1FE8] dark:text-[#D946EF] shrink-0" />
            <h3 className="font-display text-sm font-bold truncate">
              imchat.im Messages
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-white/55 truncate mt-0.5">
            {config.weedchatAppUrl
              ? `Connected · ${config.weedchatChannel}`
              : 'Connect imchat.im or your app link'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenMessages ? (
            <button
              type="button"
              onClick={onOpenMessages}
              className="px-3 py-1.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <span>Message</span>
            </button>
          ) : (
            <a
              href={buildImchatMessageUrl({
                baseUrl: config.weedchatAppUrl,
                recipientHandle: activeVideo?.authorHandle,
                recipientName: activeVideo?.authorName,
                videoId: activeVideo?.id,
                videoTitle: activeVideo?.title,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <span>Message</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            aria-label="Configure imchat connection"
            className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
              showSettings
                ? 'bg-slate-200 dark:bg-white/20 text-slate-900 dark:text-white'
                : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white/85 hover:bg-slate-200 dark:hover:bg-white/15'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{showSettings ? 'Done' : 'Setup'}</span>
          </button>
        </div>
      </div>

      {/* Connection Form */}
      {showSettings && (
        <form
          onSubmit={handleTestAndSave}
          className="p-4 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0F0F15] space-y-3"
        >
          <div className="space-y-1.5">
            <label htmlFor="wc-url" className="block text-xs font-medium text-slate-700 dark:text-white/75">
              imchat.im / Partner App URL
            </label>
            <div className="relative">
              <Link2 className="w-3.5 h-3.5 text-slate-400 dark:text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="wc-url"
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="https://www.imchat.im"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white dark:bg-[#181822] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <button
                type="button"
                onClick={() => setDraftUrl(DEFAULT_IMCHAT_URL)}
                className="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-white/8 hover:bg-slate-300/80 dark:hover:bg-white/15 text-[11px] text-slate-700 dark:text-white/80"
              >
                www.imchat.im
              </button>
              <button
                type="button"
                onClick={() => setDraftUrl(IMCHAT_AISTUDIO_URL)}
                className="px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-white/8 hover:bg-slate-300/80 dark:hover:bg-white/15 text-[11px] text-slate-700 dark:text-white/80"
              >
                imchat AI Studio App
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="wc-chan" className="block text-[11px] text-slate-600 dark:text-white/60 mb-1">
                Room / Channel
              </label>
              <input
                id="wc-chan"
                type="text"
                value={draftChannel}
                onChange={(e) => setDraftChannel(e.target.value)}
                placeholder="#general"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#181822] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#9B1FE8]"
              />
            </div>
            <div>
              <label htmlFor="wc-handle" className="block text-[11px] text-slate-600 dark:text-white/60 mb-1">
                {isGuest ? 'Guest Identity (By Name)' : 'Your Chat Handle'}
              </label>
              <input
                id="wc-handle"
                type="text"
                value={isGuest ? currentUserName : draftHandle}
                onChange={(e) => {
                  if (!isGuest) setDraftHandle(e.target.value);
                }}
                readOnly={isGuest}
                placeholder={isGuest ? 'Your Name' : '@creator'}
                className={`w-full px-3 py-2 rounded-xl bg-white dark:bg-[#181822] border border-slate-200 dark:border-white/10 text-xs focus:outline-none focus:border-[#9B1FE8] ${
                  isGuest ? 'text-slate-500 dark:text-white/65 cursor-not-allowed' : 'text-slate-900 dark:text-white'
                }`}
              />
            </div>
          </div>

          {pingResult && (
            <div
              className={`rounded-xl px-3 py-2 text-xs flex items-center gap-2 ${
                pingResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-500/30'
                  : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-500/30'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{pingResult.message}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={testingConnection}
            className="w-full py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold transition-colors disabled:opacity-60"
          >
            {testingConnection ? 'Connecting...' : 'Test & Save Connection'}
          </button>
        </form>
      )}

      {/* Quick Share Active Reel Banner */}
      {targetVideo && (
        <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 bg-purple-50 dark:bg-[#1B1526] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-[#7C3AED] dark:text-[#E040FB] font-semibold">
              {pendingShareVideo ? 'Ready to share reel' : 'Active reel'}
            </p>
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {targetVideo.title} · {targetVideo.authorHandle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendToWeedchat(targetVideo)}
              className="px-3 py-1.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold whitespace-nowrap"
            >
              Send Reel
            </button>
            {deepLinkUrl && (
              <a
                href={deepLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open in WeedChat app"
                className="w-8 h-8 rounded-full bg-white dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/20 border border-slate-200 dark:border-transparent flex items-center justify-center text-slate-800 dark:text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 no-scrollbar">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className="rounded-2xl bg-slate-50 dark:bg-[#1B1B24] border border-slate-200 dark:border-white/8 p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {msg.senderName}{' '}
                {msg.senderHandle ? (
                  <span className="text-slate-500 dark:text-white/50 font-normal">{msg.senderHandle}</span>
                ) : (
                  <span className="text-slate-400 dark:text-white/40 font-normal text-[11px]">· Guest</span>
                )}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-white/45 shrink-0">{msg.channel}</span>
            </div>

            {msg.stickerUrl ? (
              <div className="pt-0.5">
                <img
                  src={msg.stickerUrl}
                  alt={msg.stickerLabel || 'Sticker'}
                  className="w-24 h-24 object-contain rounded-xl"
                />
              </div>
            ) : msg.stickerLabel && msg.text.length <= 4 ? (
              <div className="pt-0.5 text-5xl leading-none select-none animate-bounce">
                {msg.text}
              </div>
            ) : (
              <p className="text-xs text-slate-700 dark:text-white/85 leading-relaxed">{msg.text}</p>
            )}

            {msg.videoCard && (
              <div className="rounded-xl bg-white dark:bg-[#121218] border border-slate-200 dark:border-white/10 p-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onJumpToVideo(msg.videoCard!.videoId)}
                  className="min-w-0 text-left hover:opacity-85 transition-opacity"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {msg.videoCard.title}
                  </p>
                  <p className="text-[11px] text-[#9B1FE8] dark:text-[#D946EF] truncate">
                    Watch reel · {msg.videoCard.authorHandle}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `${msg.videoCard!.title} by ${msg.videoCard!.authorHandle} — ${window.location.href}`
                    );
                    setCopiedId(msg.id);
                    window.setTimeout(() => setCopiedId(null), 1500);
                  }}
                  aria-label="Copy share snippet"
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-[11px] font-medium text-slate-800 dark:text-white flex items-center gap-1 shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Animated Emoji & App Stickers Picker */}
      {showPicker && (
        <StickerEmojiPicker
          initialTab="stickers"
          onSelectEmoji={(emoji) => setChatText((prev) => `${prev}${emoji}`)}
          onSelectSticker={(stk: AppSticker) => {
            setShowPicker(false);
            const txt = stk.emoji ? stk.emoji : stk.label;
            setMessages((prev) => [
              ...prev,
              {
                id: `stk_${Date.now()}`,
                channel: config.weedchatChannel || '#general',
                senderHandle: isGuest ? '' : config.weedchatHandle || currentUserHandle,
                senderName: currentUserName,
                text: stk.url ? stk.label : txt,
                stickerUrl: stk.url || undefined,
                stickerLabel: stk.label,
                relayedToExternal: false,
                createdAt: new Date().toISOString(),
              },
            ]);
            setChatText('');
          }}
          onClose={() => setShowPicker(false)}
        />
      )}

      {/* Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendToWeedchat(null);
        }}
        className="p-3 border-t border-slate-200 dark:border-white/10 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={() => setShowPicker((v) => !v)}
          aria-label="Open emojis and stickers"
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            showPicker
              ? 'bg-[#9B1FE8] text-white'
              : 'bg-slate-100 dark:bg-[#16151C] text-slate-600 dark:text-white/75 hover:text-[#9B1FE8]'
          }`}
        >
          <Smile className="w-4 h-4 animate-[pulse_3s_ease-in-out_infinite]" />
        </button>
        <input
          type="text"
          maxLength={300}
          value={chatText}
          onChange={(e) => setChatText(e.target.value)}
          placeholder={`Message ${config.weedchatChannel || '#general'}...`}
          className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-slate-50 dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/40 focus:outline-none focus:border-[#9B1FE8]"
        />
        <button
          type="submit"
          disabled={sending || !chatText.trim()}
          aria-label="Send message to WeedChat"
          className="w-10 h-10 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
