import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  Clock,
  Film,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Play,
  Send,
  Smile,
  Trash2,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';
import { CreatorItem, VideoItem } from '../data/showcase';
import { apiUrl, parseJsonResponse } from '../lib/api';
import { AppSticker } from '../lib/stickers';
import { CallOverlay } from './CallOverlay';
import { MediaThumb } from './MediaThumb';
import { StickerEmojiPicker } from './StickerEmojiPicker';

export interface MessageRecipient {
  name: string;
  handle: string;
  avatarUrl?: string;
  video?: VideoItem;
}

interface ChatEntry {
  id: string;
  direction: 'incoming' | 'outgoing';
  senderName: string;
  senderInitials: string;
  text: string;
  timeLabel: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'reel' | 'sticker';
  stickerEmoji?: string;
  stickerLabel?: string;
  videoId?: string;
  videoTitle?: string;
  isVoice?: boolean;
}

interface MessagesPageProps {
  recipient: MessageRecipient | null;
  creators: CreatorItem[];
  activeVideo: VideoItem | null;
  currentUserName: string;
  currentUserHandle: string;
  isGuest?: boolean;
  imchatAppUrl: string;
  channel: string;
  onSelectRecipient: (next: MessageRecipient) => void;
  onBack: () => void;
  onJumpToVideo: (videoId: string) => void;
  onRecordShare?: (
    video: VideoItem,
    message: string,
    deliveryStatus: 'relayed' | 'queued' | 'deep_link'
  ) => Promise<void>;
  onToast?: (msg: string) => void;
}


function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'IM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function formatNowTime(): string {
  try {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '13:19';
  }
}

export const MessagesPage: React.FC<MessagesPageProps> = ({
  recipient,
  creators,
  activeVideo,
  currentUserName,
  currentUserHandle,
  isGuest = false,
  imchatAppUrl,
  channel,
  onSelectRecipient,
  onBack,
  onJumpToVideo,
  onRecordShare,
  onToast,
}) => {
  const displayRecipientName = recipient?.name?.trim() || 'IMChat';
  const displayRecipientHandle = recipient?.handle?.trim() || '@imchat';
  const recipientInitials = useMemo(
    () => getInitials(displayRecipientName),
    [displayRecipientName]
  );

  const storageKey = `imchat_messages_thread_v1_${displayRecipientHandle.toLowerCase()}`;

  const buildWelcomeMessage = (name: string): ChatEntry => ({
    id: `welcome_${displayRecipientHandle}`,
    direction: 'incoming',
    senderName: displayRecipientName,
    senderInitials: getInitials(displayRecipientName) === 'IM' ? 'ER' : getInitials(displayRecipientName),
    text: `Welcome ${name || 'friend'}! Welcome to Our Messaging Platform where you can Connect with Your Friends and Family. Start chatting with friends in your native language, explore Reels & gallery moments, and enjoy crystal-clear voice and video calls.`,
    timeLabel: 'Received 13:19',
  });

  const [messages, setMessages] = useState<ChatEntry[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatEntry[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [buildWelcomeMessage(currentUserName)];
  });

  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [callBanner, setCallBanner] = useState<{ mode: 'voice' | 'video'; active: boolean } | null>(
    null
  );
  const [recordingVoice, setRecordingVoice] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Switch thread when recipient changes
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatEntry[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setMessages([buildWelcomeMessage(currentUserName)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist messages locally
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(messages.slice(-100)));
    } catch {
      // ignore storage errors
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, storageKey]);

  // Sync any shared messages from server relay
  useEffect(() => {
    let active = true;
    const fetchRelay = async () => {
      try {
        const res = await fetch(apiUrl('/api/weedchat/messages'));
        if (!res.ok) return;
        const data = await parseJsonResponse<{
          messages?: Array<{
            id: string;
            senderHandle: string;
            senderName: string;
            text: string;
            createdAt: string;
            videoCard?: {
              videoId: string;
              title: string;
              authorHandle: string;
              thumbnailUrl?: string;
            };
          }>;
        }>(res);
        if (!active || !Array.isArray(data.messages) || data.messages.length === 0) return;
        setMessages((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const additions: ChatEntry[] = [];
          for (const srv of data.messages!) {
            if (existingIds.has(srv.id)) continue;
            if (!srv.text) continue;
            const isSelf =
              srv.senderName === currentUserName ||
              (currentUserHandle && srv.senderHandle === currentUserHandle);
            additions.push({
              id: srv.id,
              direction: isSelf ? 'outgoing' : 'incoming',
              senderName: srv.senderName || displayRecipientName,
              senderInitials: getInitials(srv.senderName || displayRecipientName),
              text: srv.text,
              timeLabel: isSelf ? `Sent ${formatNowTime()}` : `Received ${formatNowTime()}`,
              mediaUrl: srv.videoCard?.thumbnailUrl,
              mediaType: srv.videoCard ? 'reel' : undefined,
              videoId: srv.videoCard?.videoId,
              videoTitle: srv.videoCard?.title,
            });
          }
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      } catch {
        // ignore relay errors on static hosts
      }
    };
    void fetchRelay();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const relayToImchat = async (text: string, videoCard?: VideoItem | null) => {
    try {
      const res = await fetch(apiUrl('/api/weedchat/share'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: imchatAppUrl,
          channel: channel || '#general',
          senderHandle: isGuest ? '' : currentUserHandle,
          senderName: currentUserName,
          text,
          videoCard: videoCard
            ? {
                videoId: videoCard.id,
                title: videoCard.title,
                authorHandle: videoCard.authorHandle,
                thumbnailUrl: videoCard.thumbnailUrl || videoCard.authorAvatar,
              }
            : undefined,
        }),
      });
      if (res.ok && videoCard && onRecordShare) {
        const data = await parseJsonResponse<{
          relay?: { delivered?: boolean };
        }>(res);
        await onRecordShare(
          videoCard,
          text,
          data.relay?.delivered ? 'relayed' : imchatAppUrl ? 'deep_link' : 'queued'
        );
      }
    } catch {
      // ignore offline or static-host relay errors; local chat message remains visible
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setShowEmojiPicker(false);

    const newMsg: ChatEntry = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      direction: 'outgoing',
      senderName: currentUserName,
      senderInitials: getInitials(currentUserName),
      text: trimmed,
      timeLabel: `Sent ${formatNowTime()}`,
    };
    setMessages((prev) => [...prev, newMsg]);
    setInputText('');

    await relayToImchat(trimmed, null);
    setSending(false);
  };

  const handleSendSticker = async (sticker: AppSticker) => {
    setShowEmojiPicker(false);
    const label = sticker.label || 'Sticker';
    const newMsg: ChatEntry = {
      id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      direction: 'outgoing',
      senderName: currentUserName,
      senderInitials: getInitials(currentUserName),
      text: sticker.emoji ? sticker.emoji : label,
      timeLabel: `Sent ${formatNowTime()}`,
      mediaUrl: sticker.url,
      mediaType: 'sticker',
      stickerEmoji: sticker.emoji,
      stickerLabel: label,
    };
    setMessages((prev) => [...prev, newMsg]);
    await relayToImchat(sticker.emoji ? sticker.emoji : `[Sticker: ${label}]`, null);
  };

  const handleShareReel = async (vid: VideoItem) => {
    const shareText = `Shared reel: "${vid.title}" by ${vid.authorHandle}`;
    const newMsg: ChatEntry = {
      id: `reel_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      direction: 'outgoing',
      senderName: currentUserName,
      senderInitials: getInitials(currentUserName),
      text: shareText,
      timeLabel: `Sent ${formatNowTime()}`,
      mediaUrl: vid.thumbnailUrl || vid.mediaUrl,
      mediaType: 'reel',
      videoId: vid.id,
      videoTitle: vid.title,
    };
    setMessages((prev) => [...prev, newMsg]);
    setShowMenu(false);
    await relayToImchat(shareText, vid);
    onToast?.(`Shared "${vid.title}" to imchat`);
  };

  const handleMediaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingMedia(true);
    const isVideo = file.type.startsWith('video/');
    let mediaUrl = URL.createObjectURL(file);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(apiUrl('/api/upload'), { method: 'POST', body: formData });
      if (res.ok) {
        const data = await parseJsonResponse<{ url?: string }>(res);
        if (data.url) mediaUrl = data.url;
      }
    } catch {
      // fall back to local object URL preview
    } finally {
      setUploadingMedia(false);
    }

    const msgText = isVideo ? `Shared video: ${file.name}` : `Shared photo: ${file.name}`;
    const newMsg: ChatEntry = {
      id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      direction: 'outgoing',
      senderName: currentUserName,
      senderInitials: getInitials(currentUserName),
      text: msgText,
      timeLabel: `Sent ${formatNowTime()}`,
      mediaUrl,
      mediaType: isVideo ? 'video' : 'image',
    };
    setMessages((prev) => [...prev, newMsg]);
    await relayToImchat(msgText, null);
    onToast?.('Media shared in chat & imchat');
  };

  const handleToggleVoiceNote = () => {
    if (!recordingVoice) {
      setRecordingVoice(true);
      return;
    }
    setRecordingVoice(false);
    const newMsg: ChatEntry = {
      id: `voice_${Date.now()}`,
      direction: 'outgoing',
      senderName: currentUserName,
      senderInitials: getInitials(currentUserName),
      text: 'Voice message · 0:04',
      timeLabel: `Sent ${formatNowTime()}`,
      isVoice: true,
    };
    setMessages((prev) => [...prev, newMsg]);
  };

  return (
    <div className="flex flex-col h-[100dvh] lg:h-screen w-full bg-[#F5F7FA] text-slate-900 relative overflow-hidden">
      {/* Top Vibrant Purple Header matching screenshot */}
      <header
        className="shrink-0 bg-[#7E22CE] px-3 py-3 flex items-center justify-between gap-2 shadow-md relative z-20"
        style={{
          backgroundImage:
            'linear-gradient(90deg, var(--app-gradient-from, #7C2AE8), var(--app-gradient-to, #8B2CF5))',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:bg-white/15 transition-colors shrink-0"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>

          <button
            type="button"
            onClick={() => setShowContacts((v) => !v)}
            className="flex items-center gap-3 min-w-0 text-left"
          >
            <div className="relative shrink-0">
              {recipient?.avatarUrl ? (
                <div className="w-11 h-11 rounded-full overflow-hidden ring-2 ring-amber-400/90 bg-[#D99B26]">
                  <MediaThumb
                    src={recipient.avatarUrl}
                    alt={displayRecipientName}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#D99B26] ring-2 ring-amber-400/90 flex items-center justify-center text-white font-display font-bold text-base">
                  {recipientInitials}
                </div>
              )}
              <span
                aria-label="Online"
                className="w-3.5 h-3.5 rounded-full bg-[#10B981] border-2 border-[#822AEF] absolute -bottom-0.5 -right-0.5"
              />
            </div>

            <div className="min-w-0">
              <h1 className="font-display text-[17px] font-bold text-white leading-tight truncate">
                {displayRecipientName}
              </h1>
              <p className="text-xs text-white/90 truncate">Available on IMChat</p>
            </div>
          </button>
        </div>

        {/* Right Header Actions: Voice Call | Video Call | More */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCallBanner({ mode: 'voice', active: true })}
            aria-label="Start voice call"
            className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
          >
            <Phone className="w-4 h-4 fill-white" />
          </button>
          <button
            type="button"
            onClick={() => setCallBanner({ mode: 'video', active: true })}
            aria-label="Start video call"
            className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
          >
            <Video className="w-5 h-5 fill-white" />
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMenu((v) => !v)}
              aria-label="More options"
              className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-12 w-56 rounded-2xl bg-white border border-slate-200 shadow-xl py-1.5 z-30 text-xs font-semibold text-slate-800">
                {activeVideo && (
                  <button
                    type="button"
                    onClick={() => void handleShareReel(activeVideo)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center gap-2.5"
                  >
                    <Film className="w-4 h-4 text-[#7C2AE8]" />
                    <span className="truncate">Share active reel to IMChat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowContacts(true);
                    setShowMenu(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center gap-2.5"
                >
                  <UserIcon className="w-4 h-4 text-[#00B87C]" />
                  <span>Switch conversation</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMessages([buildWelcomeMessage(currentUserName)]);
                    setShowMenu(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-red-50 text-red-600 flex items-center gap-2.5"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear chat</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Full-Screen Video / Audio Call Screen matching screenshot */}
      {callBanner?.active && (
        <CallOverlay
          mode={callBanner.mode}
          recipientName={displayRecipientName}
          recipientAvatar={recipient?.avatarUrl}
          onSwitchMode={(nextMode) => setCallBanner({ mode: nextMode, active: true })}
          onEndCall={() => setCallBanner(null)}
        />
      )}

      {/* Optional Contact Switcher Sheet */}
      {showContacts && (
        <div className="shrink-0 bg-white border-b border-slate-200 px-3 py-2.5 shadow-sm z-10">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">Select IMChat Contact</span>
            <button
              type="button"
              onClick={() => setShowContacts(false)}
              className="p-1 rounded-full hover:bg-slate-100 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {creators.slice(0, 8).map((c) => (
              <button
                key={c.uid}
                type="button"
                onClick={() => {
                  onSelectRecipient({
                    name: c.displayName,
                    handle: c.handle,
                    avatarUrl: c.avatarUrl,
                  });
                  setShowContacts(false);
                }}
                className="flex flex-col items-center gap-1 shrink-0 w-16"
              >
                <div className="w-11 h-11 rounded-full overflow-hidden border-2 border-[#7C2AE8]/40">
                  <MediaThumb
                    src={c.avatarUrl}
                    alt={c.displayName}
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="text-[10px] font-semibold text-slate-700 truncate w-full text-center">
                  {c.displayName.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scrollable Chat Area */}
      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-4">
        {/* Centered "Today" Date Chip */}
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white shadow-sm border border-slate-100 text-xs font-semibold text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-[#7C2AE8]" />
            <span>Today</span>
          </span>
        </div>

        {/* Message Bubbles */}
        {messages.map((msg) => {
          if (msg.direction === 'incoming') {
            return (
              <div key={msg.id} className="space-y-1.5">
                <div className="flex items-end gap-2.5 max-w-[90%]">
                  <div className="w-8 h-8 rounded-full bg-[#00B87C] text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-sm">
                    {msg.senderInitials}
                  </div>
                  <div className="rounded-[24px] rounded-bl-md bg-[#00B87C] text-white px-5 py-4 shadow-sm text-[15px] leading-[1.5] font-medium space-y-2.5">
                    {msg.mediaUrl && (
                      <div className="rounded-2xl overflow-hidden bg-black/20">
                        {msg.mediaType === 'video' ? (
                          <video
                            src={msg.mediaUrl}
                            controls
                            playsInline
                            className="w-full max-h-60 object-cover"
                          />
                        ) : (
                          <img
                            src={msg.mediaUrl}
                            alt={msg.videoTitle || 'Shared media'}
                            className="w-full max-h-60 object-cover"
                          />
                        )}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    {msg.videoId && (
                      <button
                        type="button"
                        onClick={() => onJumpToVideo(msg.videoId!)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/20 hover:bg-white/30 text-xs font-semibold"
                      >
                        <Play className="w-3.5 h-3.5 fill-white" />
                        <span>Watch Reel</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 pl-11 text-xs text-slate-500">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>{msg.timeLabel}</span>
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="flex flex-col items-end space-y-1">
              {msg.mediaType === 'sticker' ? (
                <div className="px-2 py-1">
                  {msg.mediaUrl ? (
                    <img
                      src={msg.mediaUrl}
                      alt={msg.stickerLabel || 'Sticker'}
                      className="w-28 h-28 object-contain drop-shadow-md"
                    />
                  ) : (
                    <span className="text-6xl leading-none inline-block animate-[bounce_2.4s_ease-in-out_infinite]">
                      {msg.stickerEmoji || msg.text}
                    </span>
                  )}
                </div>
              ) : (
              <div className="rounded-[24px] rounded-br-md bg-[#7C2AE8] text-white px-4 py-3 max-w-[82%] shadow-sm text-[14px] leading-relaxed font-medium space-y-2">
                {msg.mediaUrl && (
                  <div className="rounded-2xl overflow-hidden bg-black/20">
                    {msg.mediaType === 'video' ? (
                      <video
                        src={msg.mediaUrl}
                        controls
                        playsInline
                        className="w-full max-h-60 object-cover"
                      />
                    ) : (
                      <img
                        src={msg.mediaUrl}
                        alt={msg.videoTitle || 'Shared media'}
                        className="w-full max-h-60 object-cover"
                      />
                    )}
                  </div>
                )}
                {msg.isVoice ? (
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-[#A7F3D0]" />
                    <span>{msg.text}</span>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                )}
                {msg.videoId && (
                  <button
                    type="button"
                    onClick={() => onJumpToVideo(msg.videoId!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 hover:bg-white/30 text-xs font-semibold"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Open Reel</span>
                  </button>
                )}
              </div>
              )}
              <div className="flex items-center gap-1 pr-1 text-[11px] text-slate-500">
                <Check className="w-3.5 h-3.5 text-[#00B87C]" />
                <span>{msg.timeLabel}</span>
              </div>
            </div>
          );
        })}

        <div ref={bottomRef} />
      </div>

      {/* Animated Emoji & App Stickers Picker */}
      {showEmojiPicker && (
        <StickerEmojiPicker
          initialTab="stickers"
          variant="light"
          onSelectEmoji={(emoji) => setInputText((prev) => `${prev}${emoji}`)}
          onSelectSticker={(stk) => void handleSendSticker(stk)}
          onClose={() => setShowEmojiPicker(false)}
        />
      )}

      {/* Pending Upload Indicator */}
      {uploadingMedia && (
        <div className="shrink-0 bg-purple-50 text-[#7C2AE8] px-4 py-1.5 text-xs font-semibold text-center border-t border-purple-100">
          Uploading media to share with IMChat...
        </div>
      )}

      {/* Bottom White Composer Bar matching screenshot */}
      <form
        onSubmit={(e) => void handleSendText(e)}
        className="shrink-0 bg-white border-t border-slate-100 px-3 py-2.5 flex items-center gap-2.5"
      >
        <button
          type="button"
          onClick={handleToggleVoiceNote}
          aria-label={recordingVoice ? 'Stop voice note' : 'Record voice note'}
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            recordingVoice
              ? 'bg-red-500 text-white animate-pulse'
              : 'bg-[#E8F8F2] hover:bg-[#D1F2E5] text-[#00A86B]'
          }`}
        >
          <Mic className="w-5 h-5" />
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-2 bg-[#F1F5F9] rounded-full px-3.5 py-2">
          <button
            type="button"
            onClick={() => setShowEmojiPicker((v) => !v)}
            aria-label="Open emojis and stickers"
            className="relative text-slate-500 hover:text-slate-800 shrink-0 transition-transform hover:scale-110"
          >
            <Smile className="w-5 h-5 animate-[pulse_3s_ease-in-out_infinite]" />
            <span className="w-2 h-2 rounded-full bg-[#00B87C] absolute -top-0.5 -right-0.5 border border-[#F1F5F9]" />
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={recordingVoice ? 'Recording... tap mic to send' : 'Type message'}
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo or video"
            className="text-slate-500 hover:text-slate-800 shrink-0"
          >
            <Paperclip className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            aria-label="Capture photo or video"
            className="text-slate-500 hover:text-slate-800 shrink-0"
          >
            <Camera className="w-5 h-5" />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleMediaFile}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*,video/*"
            capture="environment"
            onChange={handleMediaFile}
            className="hidden"
          />
        </div>

        {inputText.trim() && (
          <button
            type="submit"
            disabled={sending}
            aria-label="Send message"
            className="w-10 h-10 rounded-full bg-[#7C2AE8] hover:bg-[#6D28D9] text-white flex items-center justify-center shrink-0 shadow-sm transition-colors disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </form>
    </div>
  );
};
