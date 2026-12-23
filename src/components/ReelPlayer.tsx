import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Heart,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Plus,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { VideoItem, formatCompactCount } from '../data/showcase';
import { buildYouTubeEmbedUrl, parseExternalMediaUrl } from '../lib/externalMedia';
import { MediaThumb } from './MediaThumb';

interface ReelPlayerProps {
  video: VideoItem;
  isLiked: boolean;
  isSaved: boolean;
  isFollowing: boolean;
  onToggleLike: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleFollow: (creatorId: string, handle: string) => void;
  onOpenComments: (video: VideoItem) => void;
  onShareWeedchat: (video: VideoItem) => void;
  onOpenCreator: (creatorId: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
}

const EFFECT_FILTERS: Record<string, string> = {
  Natural: '',
  'Warm Gold': 'saturate(1.2) contrast(1.06) sepia(0.14)',
  'Violet Stage': 'saturate(1.25) contrast(1.1) hue-rotate(-10deg)',
  'Film Noir': 'grayscale(0.85) contrast(1.22)',
};

export const ReelPlayer: React.FC<ReelPlayerProps> = ({
  video,
  isLiked,
  isSaved,
  isFollowing,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onOpenComments,
  onShareWeedchat,
  onOpenCreator,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
}) => {
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [heartBurst, setHeartBurst] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef(0);

  const externalMedia = parseExternalMediaUrl(video.mediaUrl);
  const isEmbedVideo = Boolean(externalMedia?.isEmbed && externalMedia.embedUrl);
  const embedFrameUrl =
    externalMedia?.provider === 'youtube' && externalMedia.videoId
      ? buildYouTubeEmbedUrl(externalMedia.videoId, { muted })
      : externalMedia?.embedUrl || null;
  const resolvedVideoSrc =
    externalMedia?.provider === 'dropbox' ? externalMedia.playableUrl : video.mediaUrl;

  const isNativeVideo =
    !isEmbedVideo &&
    (video.mediaType === 'video' ||
      externalMedia?.provider === 'dropbox' ||
      externalMedia?.provider === 'direct_video' ||
      /\.(mp4|webm|mov)(\?|$)/i.test(video.mediaUrl) ||
      video.mediaUrl.startsWith('blob:'));

  useEffect(() => {
    setPlaying(true);
    setProgress(0);
  }, [video.id]);

  useEffect(() => {
    if (isEmbedVideo) return;

    if (isNativeVideo && videoRef.current) {
      if (playing) {
        void videoRef.current.play().catch(() => {});
      } else {
        videoRef.current.pause();
      }
      videoRef.current.muted = muted;
      return;
    }

    if (!playing) return;
    const durationMs = video.durationLabel === '0:60' ? 60000 : 15000;
    const stepMs = 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + (stepMs / durationMs) * 100;
        return next >= 100 ? 0 : next;
      });
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [isEmbedVideo, isNativeVideo, playing, muted, video.id, video.durationLabel]);

  const handleStageTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (!isLiked) {
        onToggleLike(video);
      }
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 600);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    setPlaying((p) => !p);
  };

  const filterStyle = EFFECT_FILTERS[video.effectName] || '';

  return (
    <div className="relative w-full h-full bg-[#101016] rounded-none lg:rounded-3xl overflow-hidden select-none shadow-2xl border-0 lg:border lg:border-white/10">
      {/* Media Surface */}
      {isEmbedVideo && embedFrameUrl ? (
        <div className="absolute inset-0 bg-black">
          <iframe
            key={`${video.id}_${muted ? 'm' : 'u'}`}
            src={embedFrameUrl}
            title={video.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="w-full h-full border-0"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label={playing ? `Pause ${video.title}` : `Play ${video.title}`}
          onClick={handleStageTap}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setPlaying((p) => !p);
            }
          }}
          className="absolute inset-0 cursor-pointer focus:outline-none"
        >
          {isNativeVideo ? (
            <video
              ref={videoRef}
              src={resolvedVideoSrc}
              poster={video.thumbnailUrl || undefined}
              loop
              playsInline
              muted={muted}
              onTimeUpdate={(e) => {
                const el = e.currentTarget;
                if (el.duration > 0) {
                  setProgress((el.currentTime / el.duration) * 100);
                }
              }}
              style={{ filter: filterStyle }}
              className="w-full h-full object-cover"
            />
          ) : video.mediaType === 'text' ? (
            <div
              style={{ filter: filterStyle }}
              className="w-full h-full bg-gradient-to-br from-[#2B124C] via-[#150E24] to-[#09090D] flex flex-col items-center justify-center p-8 text-center"
            >
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white max-w-xs leading-snug">
                {video.title}
              </p>
              {video.caption && (
                <p className="mt-4 text-sm text-white/80 max-w-xs">{video.caption}</p>
              )}
            </div>
          ) : (
            <div
              className="w-full h-full transition-transform duration-[15000ms] ease-linear"
              style={{
                transform: playing ? 'scale(1.06)' : 'scale(1.0)',
                filter: filterStyle,
              }}
            >
              <MediaThumb
                src={video.mediaUrl}
                alt={video.title}
                fallbackLabel={video.title}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {/* Measured Contrast Scrims */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {/* Center Play / Pause Indicator */}
          {!playing && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/20 flex items-center justify-center text-white">
                <Play className="w-7 h-7 fill-white translate-x-0.5" />
              </div>
            </div>
          )}

          {/* Double-Tap Heart Burst */}
          {heartBurst && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <Heart className="w-20 h-20 text-[#D946EF] fill-[#D946EF] animate-ping" />
            </div>
          )}
        </div>
      )}

      {/* Live Broadcast Header Strip (only when genuinely Live) */}
      {video.isLive && (
        <div className="absolute top-14 lg:top-4 left-4 right-16 z-20 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenCreator(video.authorId)}
            className="flex items-center gap-2.5 bg-black/50 backdrop-blur-md rounded-full pl-1.5 pr-3 py-1.5 hover:bg-black/70 transition-colors"
          >
            <MediaThumb
              src={video.authorAvatar}
              alt={video.authorName}
              className="w-8 h-8 rounded-full object-cover"
            />
            <div className="text-left leading-tight">
              <p className="text-xs font-semibold text-white truncate max-w-[110px]">
                {video.authorHandle}
              </p>
              <p className="text-[11px] text-white/80 flex items-center gap-1.5 tabular-nums">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>Live</span>
                <span aria-hidden="true">·</span>
                <span>{formatCompactCount(video.liveViewers || 2300)}</span>
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onToggleFollow(video.authorId, video.authorHandle)}
            className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              isFollowing
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-[#9B1FE8] text-white hover:bg-[#AD38F5]'
            }`}
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>
        </div>
      )}

      {/* Desktop Previous / Next Reel Controls */}
      {(hasPrev || hasNext) && (
        <div className="hidden lg:flex flex-col gap-2 absolute right-3.5 top-1/2 -translate-y-44 z-20">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrev}
            aria-label="Previous reel"
            className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center text-white disabled:opacity-30 hover:bg-black/70 transition-colors"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={!hasNext}
            onClick={onNext}
            aria-label="Next reel"
            className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center text-white disabled:opacity-30 hover:bg-black/70 transition-colors"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Right Action Rail */}
      <div className="absolute right-3 bottom-20 lg:bottom-6 z-20 flex flex-col items-center gap-3.5">
        {/* Creator Avatar + Quick Follow */}
        <div className="relative mb-1">
          <button
            type="button"
            onClick={() => onOpenCreator(video.authorId)}
            aria-label={`View ${video.authorName}'s profile`}
            className="w-12 h-12 rounded-full overflow-hidden border-2 border-white shadow-lg block"
          >
            <MediaThumb
              src={video.authorAvatar}
              alt={video.authorName}
              className="w-full h-full object-cover"
            />
          </button>
          {!isFollowing && (
            <button
              type="button"
              onClick={() => onToggleFollow(video.authorId, video.authorHandle)}
              aria-label={`Follow ${video.authorHandle}`}
              className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#9B1FE8] text-white flex items-center justify-center border-2 border-[#09090D] hover:bg-[#AD38F5] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Like */}
        <button
          type="button"
          onClick={() => onToggleLike(video)}
          aria-label="Like video"
          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-1 text-white group"
        >
          <div className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center group-active:scale-90 transition-transform">
            <Heart
              className={`w-6 h-6 transition-colors ${
                isLiked ? 'text-[#C026D3] fill-[#C026D3]' : 'text-white'
              }`}
            />
          </div>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {formatCompactCount(video.likesCount)}
          </span>
        </button>

        {/* Comments */}
        <button
          type="button"
          onClick={() => onOpenComments(video)}
          aria-label="Open comments"
          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-1 text-white group"
        >
          <div className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center group-active:scale-90 transition-transform">
            <MessageCircle className="w-6 h-6" />
          </div>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {formatCompactCount(video.commentsCount)}
          </span>
        </button>

        {/* Save */}
        <button
          type="button"
          onClick={() => onToggleSave(video)}
          aria-label="Save video"
          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-1 text-white group"
        >
          <div className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center group-active:scale-90 transition-transform">
            <Bookmark
              className={`w-5 h-5 transition-colors ${
                isSaved ? 'text-[#E040FB] fill-[#E040FB]' : 'text-white'
              }`}
            />
          </div>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {isSaved ? 'Saved' : 'Save'}
          </span>
        </button>

        {/* Share to imchat */}
        <button
          type="button"
          onClick={() => onShareWeedchat(video)}
          aria-label="Share to imchat"
          className="min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-1 text-white group"
        >
          <div className="w-11 h-11 rounded-full bg-[#9B1FE8]/85 backdrop-blur-md flex items-center justify-center group-active:scale-90 transition-transform shadow-lg shadow-[#9B1FE8]/30">
            <Send className="w-5 h-5" />
          </div>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {formatCompactCount(video.sharesCount)}
          </span>
        </button>

        {/* Sound Mute/Unmute */}
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white"
        >
          <div className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center">
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </div>
        </button>
      </div>

      {/* Bottom Creator Info & Caption */}
      <div className="absolute left-4 right-20 bottom-20 lg:bottom-6 z-20 space-y-2 pointer-events-auto">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCreator(video.authorId)}
            className="font-display text-base font-bold text-white hover:underline text-left"
          >
            {video.authorHandle}
          </button>
          <span className="text-xs text-white/70">· {video.category}</span>
        </div>

        <p className="text-sm font-semibold text-white leading-snug">{video.title}</p>
        {video.caption && (
          <p className="text-xs text-white/85 line-clamp-2 leading-relaxed">{video.caption}</p>
        )}

        <div className="flex items-center gap-2 pt-1 text-xs text-white/85">
          <Music2 className="w-3.5 h-3.5 text-[#D946EF] shrink-0" />
          <span className="truncate max-w-[200px]">{video.soundTitle}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 text-white/80 hover:text-white"
          >
            {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{video.durationLabel}</span>
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15 z-30">
        <div
          className="h-full bg-[#B656F5] transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
};
