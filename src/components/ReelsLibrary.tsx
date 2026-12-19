import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Film,
  Heart,
  MessageSquareText,
  Play,
  Plus,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import { CreatorItem, VideoItem, formatCompactCount } from '../data/showcase';
import { MediaThumb } from './MediaThumb';
import { MessageRecipient } from './MessagesPage';

export interface LibraryUploadInput {
  title: string;
  file: File;
  objectUrl: string;
  durationLabel: string;
  isProtected: boolean;
}

interface ReelsLibraryProps {
  videos: VideoItem[];
  creators: CreatorItem[];
  currentUserId: string;
  currentUserName: string;
  currentUserHandle: string;
  likedIds: Set<string>;
  protectedMap: Record<string, boolean>;
  onToggleLike: (video: VideoItem) => void;
  onToggleProtect: (reelId: string, nextProtected: boolean) => void;
  onUploadReel: (input: LibraryUploadInput) => void;
  onDeleteReel: (reel: VideoItem) => Promise<void> | void;
  onOpenInFeed: (videoId: string) => void;
  onOpenMessages: (recipient: MessageRecipient) => void;
  onOpenCreator: (creatorId: string) => void;
  onOpenCreateStudio: () => void;
  onToast: (message: string) => void;
}

type LibraryView = 'all' | 'trending' | 'mine';
type LibrarySort = 'latest' | 'popular' | 'liked';

function getEstimatedViews(video: VideoItem, index: number): number {
  const base = Math.max(0, video.likesCount) * 14 + Math.max(0, video.sharesCount) * 8;
  if (base > 0) return base;
  return Math.max(0, 6200 - index * 900);
}

export const ReelsLibrary: React.FC<ReelsLibraryProps> = ({
  videos,
  currentUserId,
  currentUserName,
  likedIds,
  protectedMap,
  onToggleLike,
  onToggleProtect,
  onUploadReel,
  onDeleteReel,
  onOpenInFeed,
  onOpenMessages,
  onOpenCreator,
  onOpenCreateStudio,
  onToast,
}) => {
  const [view, setView] = useState<LibraryView>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [creatorFilter, setCreatorFilter] = useState('');
  const [sortBy, setSortBy] = useState<LibrarySort>('latest');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadProtected, setUploadProtected] = useState(true);
  const [uploadSubmitting, setUploadSubmitting] = useState(false);

  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<VideoItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Enrich videos with view counts and deletion protection state (default protected = true)
  const enrichedVideos = useMemo(() => {
    return videos.map((video, idx) => {
      const isProtected =
        Object.prototype.hasOwnProperty.call(protectedMap, video.id)
          ? Boolean(protectedMap[video.id])
          : true;
      const isMine =
        video.authorId === currentUserId ||
        video.authorId === 'local_user' ||
        (currentUserId === 'local_user' && video.authorId === 'guest_profile');
      return {
        video,
        views: getEstimatedViews(video, idx),
        isProtected,
        isMine,
        orderIndex: idx,
      };
    });
  }, [videos, protectedMap, currentUserId]);

  const trendingIds = useMemo(() => {
    return new Set(
      [...enrichedVideos]
        .sort((a, b) => b.views + b.video.likesCount * 10 - (a.views + a.video.likesCount * 10))
        .slice(0, Math.min(6, enrichedVideos.length))
        .map((item) => item.video.id)
    );
  }, [enrichedVideos]);

  const creatorOptions = useMemo(() => {
    const map = new Map<string, string>();
    enrichedVideos.forEach(({ video }) => {
      if (!map.has(video.authorId)) {
        map.set(video.authorId, video.authorName);
      }
    });
    return Array.from(map.entries());
  }, [enrichedVideos]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = enrichedVideos.filter(({ video, isMine }) => {
      if (view === 'mine' && !isMine) return false;
      if (view === 'trending' && !trendingIds.has(video.id)) return false;
      if (creatorFilter && video.authorId !== creatorFilter) return false;
      if (q) {
        const hay = `${video.title} ${video.authorName} ${video.authorHandle} ${video.caption} ${video.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'popular') return b.views - a.views;
      if (sortBy === 'liked') return b.video.likesCount - a.video.likesCount;
      if (view === 'trending') {
        return b.views + b.video.likesCount * 10 - (a.views + a.video.likesCount * 10);
      }
      return a.orderIndex - b.orderIndex;
    });

    return filtered;
  }, [enrichedVideos, view, trendingIds, creatorFilter, searchQuery, sortBy]);

  const previewEntry = useMemo(
    () => (previewVideoId ? enrichedVideos.find((e) => e.video.id === previewVideoId) || null : null),
    [enrichedVideos, previewVideoId]
  );

  // Close dialogs with Escape
  useEffect(() => {
    if (!uploadOpen && !previewVideoId && !pendingDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUploadOpen(false);
        setPreviewVideoId(null);
        setPendingDelete(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [uploadOpen, previewVideoId, pendingDelete]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = uploadTitle.trim();
    if (!cleanTitle) {
      onToast('Please enter a reel title.');
      return;
    }
    if (!uploadFile || !uploadFile.type.startsWith('video/')) {
      onToast('Please choose a valid video file.');
      return;
    }
    if (uploadFile.size > 100 * 1024 * 1024) {
      onToast('Please choose a video smaller than 100 MB.');
      return;
    }

    setUploadSubmitting(true);
    const objectUrl = URL.createObjectURL(uploadFile);

    let durationLabel = 'New';
    try {
      durationLabel = await new Promise<string>((resolve) => {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.src = objectUrl;
        const finish = (val: string) => {
          probe.onloadedmetadata = null;
          probe.onerror = null;
          probe.removeAttribute('src');
          probe.load();
          resolve(val);
        };
        const timer = window.setTimeout(() => finish('New'), 2500);
        probe.onloadedmetadata = () => {
          window.clearTimeout(timer);
          if (Number.isFinite(probe.duration) && probe.duration > 0) {
            const total = Math.floor(probe.duration);
            const mins = Math.floor(total / 60);
            const secs = String(total % 60).padStart(2, '0');
            finish(`${mins}:${secs}`);
          } else {
            finish('New');
          }
        };
        probe.onerror = () => {
          window.clearTimeout(timer);
          finish('New');
        };
      });
    } catch {
      durationLabel = 'New';
    }

    onUploadReel({
      title: cleanTitle,
      file: uploadFile,
      objectUrl,
      durationLabel,
      isProtected: uploadProtected,
    });

    setUploadTitle('');
    setUploadFile(null);
    setUploadProtected(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploadSubmitting(false);
    setUploadOpen(false);
    setSearchQuery('');
    setCreatorFilter('');
    setSortBy('latest');
    setView('all');
  };

  const handleRequestDelete = (video: VideoItem, isProtected: boolean, isMine: boolean) => {
    if (!isMine) {
      onToast('Only the creator can manage this reel.');
      return;
    }
    if (isProtected) {
      onToast('Deletion blocked. Turn off protection before deleting your reel.');
      return;
    }
    setPendingDelete(video);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const entry = enrichedVideos.find((e) => e.video.id === pendingDelete.id);
    if (!entry || !entry.isMine || entry.isProtected) {
      setPendingDelete(null);
      onToast('Deletion blocked: reel is protected or not owned by you.');
      return;
    }
    setIsDeleting(true);
    try {
      await onDeleteReel(pendingDelete);
      if (previewVideoId === pendingDelete.id) {
        setPreviewVideoId(null);
      }
      setPendingDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f5f0] dark:bg-[#111310] text-[#20251e] dark:text-[#f3f4ee] transition-colors duration-200 pb-24 lg:pb-12">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-11">
        {/* Top Bar matching editorial Creator Reels layout */}
        <header className="h-20 lg:h-[88px] border-b border-[#dddfd5] dark:border-[#282c25] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-[#73796e] dark:text-[#9aa193] min-w-0">
            <span className="truncate">Workspace</span>
            <span aria-hidden="true" className="text-[#a7ad9f] dark:text-[#5c6356]">
              /
            </span>
            <strong className="font-medium text-[#20251e] dark:text-[#f3f4ee] truncate">
              Reels library
            </strong>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-[#73796e] dark:text-[#9aa193] whitespace-nowrap">
              Creator community
            </span>
            <button
              type="button"
              onClick={() => onOpenInFeed(videos[0]?.id || '')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[9px] border border-[#dddfd5] dark:border-[#2e332a] text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee] hover:bg-[#e9ecdf] dark:hover:bg-[#1e231b] transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Watch feed</span>
            </button>
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[9px] bg-[#20251e] dark:bg-[#d9fb76] hover:bg-[#39442d] dark:hover:bg-[#c8eb62] text-white dark:text-[#181d15] text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#688d1c]"
            >
              <Plus className="w-4 h-4" />
              <span>Upload reel</span>
            </button>
          </div>
        </header>

        {/* Library Tabs & Filters */}
        <section aria-label="Reels library" className="pt-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
            <div
              role="tablist"
              aria-label="Reel categories"
              className="flex items-center gap-6 border-b border-[#dddfd5] dark:border-[#282c25] overflow-x-auto no-scrollbar"
            >
              {(
                [
                  { id: 'all', label: 'All reels', count: enrichedVideos.length },
                  { id: 'trending', label: 'Trending', count: trendingIds.size },
                  {
                    id: 'mine',
                    label: 'My uploads',
                    count: enrichedVideos.filter((v) => v.isMine).length,
                  },
                ] as const
              ).map((tab) => {
                const active = view === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setView(tab.id)}
                    className={`pb-3 text-[13px] inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-[#20251e] dark:text-[#f3f4ee] border-[#20251e] dark:border-[#d9fb76] font-bold'
                        : 'text-[#73796e] dark:text-[#9aa193] border-transparent hover:text-[#20251e] dark:hover:text-[#f3f4ee]'
                    }`}
                  >
                    {tab.id === 'trending' && <TrendingUp className="w-3.5 h-3.5" />}
                    <span>{tab.label}</span>
                    <span className="text-[11px] font-medium text-[#73796e] dark:text-[#9aa193] tabular-nums">
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="relative flex-1 sm:flex-none min-w-[175px]">
                <Search
                  className="w-3.5 h-3.5 text-[#73796e] dark:text-[#9aa193] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search reels or creators"
                  aria-label="Search reels or creators"
                  className="w-full sm:w-[205px] bg-transparent border border-[#dddfd5] dark:border-[#2e332a] rounded-[8px] py-2 pl-9 pr-3 text-xs text-[#20251e] dark:text-[#f3f4ee] placeholder:text-[#73796e] dark:placeholder:text-[#868e80] focus:outline-none focus:border-[#688d1c] dark:focus:border-[#d9fb76]"
                />
              </label>

              <select
                value={creatorFilter}
                onChange={(e) => setCreatorFilter(e.target.value)}
                aria-label="Filter by creator"
                className="border border-[#dddfd5] dark:border-[#2e332a] rounded-[8px] py-2 px-2.5 bg-[#f6f5f0] dark:bg-[#181c16] text-xs text-[#20251e] dark:text-[#f3f4ee] max-w-[160px] focus:outline-none focus:border-[#688d1c]"
              >
                <option value="">All creators</option>
                {creatorOptions.map(([uid, name]) => (
                  <option key={uid} value={uid}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as LibrarySort)}
                aria-label="Sort reels"
                className="border border-[#dddfd5] dark:border-[#2e332a] rounded-[8px] py-2 px-2.5 bg-[#f6f5f0] dark:bg-[#181c16] text-xs text-[#20251e] dark:text-[#f3f4ee] focus:outline-none focus:border-[#688d1c]"
              >
                <option value="latest">Latest first</option>
                <option value="popular">Most viewed</option>
                <option value="liked">Most liked</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-5">
            <h2 className="font-display text-lg font-semibold text-[#20251e] dark:text-[#f3f4ee]">
              {view === 'trending'
                ? 'Trending right now'
                : view === 'mine'
                ? 'Your creative collection'
                : 'Fresh from the community'}
            </h2>
            <p className="text-xs text-[#73796e] dark:text-[#9aa193] tabular-nums">
              {visibleItems.length} reel{visibleItems.length === 1 ? '' : 's'}
              <span aria-hidden="true"> · </span>
              {view === 'trending' ? 'Ranked by views + likes' : 'All perspectives welcome'}
            </p>
          </div>

          {/* Reels Grid */}
          {visibleItems.length === 0 ? (
            <div className="py-16 px-5 text-center border border-dashed border-[#c9cdc0] dark:border-[#32382d] rounded-[14px] space-y-3">
              <p className="font-display text-base font-semibold text-[#20251e] dark:text-[#f3f4ee]">
                No reels here yet.
              </p>
              <p className="text-xs text-[#73796e] dark:text-[#9aa193]">
                {view === 'mine'
                  ? 'Upload your first video to see it here with deletion protection enabled.'
                  : 'Try another search or upload a new perspective.'}
              </p>
              <div className="pt-1 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="px-4 py-2 rounded-[9px] bg-[#20251e] dark:bg-[#d9fb76] text-white dark:text-[#181d15] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Upload reel</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCreateStudio}
                  className="px-4 py-2 rounded-[9px] border border-[#dddfd5] dark:border-[#2e332a] text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee]"
                >
                  Open Studio
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 min-[1400px]:grid-cols-5 gap-x-4 gap-y-6">
              {visibleItems.map(({ video, views, isProtected, isMine }) => {
                const isTrending = trendingIds.has(video.id);
                const isLiked = likedIds.has(video.id);
                const isLocalVideo = video.mediaType === 'video' && Boolean(video.mediaUrl);

                return (
                  <article key={video.id} className="min-w-0 flex flex-col">
                    <div className="relative aspect-[9/12.4] rounded-[12px] overflow-hidden bg-[#dfe2d7] dark:bg-[#1e231b] group">
                      {isLocalVideo ? (
                        <video
                          src={video.mediaUrl}
                          poster={video.thumbnailUrl || undefined}
                          muted
                          preload="metadata"
                          playsInline
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <MediaThumb
                          src={video.thumbnailUrl || video.mediaUrl}
                          alt={video.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      )}

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />

                      {(isTrending || video.durationLabel === 'New') && (
                        <span
                          className={`absolute top-2.5 left-2.5 z-10 px-2 py-1 rounded-[5px] text-[10px] font-bold inline-flex items-center gap-1 ${
                            isTrending
                              ? 'bg-[#d9fb76] text-[#20251e]'
                              : 'bg-white/95 text-[#20251e]'
                          }`}
                        >
                          {isTrending ? (
                            <>
                              <TrendingUp className="w-3 h-3" />
                              <span>Trending</span>
                            </>
                          ) : (
                            <span>Fresh upload</span>
                          )}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => setPreviewVideoId(video.id)}
                        aria-label={`Play ${video.title}`}
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/20 hover:bg-white/35 border border-white/60 backdrop-blur-xs text-white flex items-center justify-center transition-all duration-150 hover:scale-105 z-10"
                      >
                        <Play className="w-4 h-4 fill-white translate-x-0.5" />
                      </button>

                      <span className="absolute bottom-2.5 left-3 z-10 text-[11px] font-semibold text-white inline-flex items-center gap-1 tabular-nums">
                        <Film className="w-3 h-3" />
                        <span>{formatCompactCount(views)} views</span>
                      </span>
                      <span className="absolute bottom-2.5 right-3 z-10 text-[11px] font-medium text-white/90 tabular-nums">
                        {video.durationLabel || '0:15'}
                      </span>
                    </div>

                    <div className="mt-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setPreviewVideoId(video.id)}
                        className="text-left w-full"
                      >
                        <h3 className="font-display text-[13px] font-semibold leading-snug text-[#20251e] dark:text-[#f3f4ee] line-clamp-2 hover:underline">
                          {video.title}
                        </h3>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCreator(video.authorId)}
                        className="text-[11px] text-[#73796e] dark:text-[#9aa193] hover:text-[#20251e] dark:hover:text-[#f3f4ee] mt-1 truncate block text-left"
                      >
                        {video.authorHandle}
                        {isMine ? ' · You' : ''}
                      </button>

                      <div className="mt-2 flex items-center gap-3 text-[11px] text-[#73796e] dark:text-[#9aa193] tabular-nums">
                        <button
                          type="button"
                          onClick={() => onToggleLike(video)}
                          className={`inline-flex items-center gap-1 transition-colors ${
                            isLiked
                              ? 'text-[#c94a30] dark:text-[#fc6846] font-semibold'
                              : 'hover:text-[#20251e] dark:hover:text-[#f3f4ee]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                          <span>{formatCompactCount(video.likesCount)}</span>
                        </button>
                        <span>{video.category}</span>
                        {isMine && isProtected && (
                          <span
                            className="ml-auto text-[#53702d] dark:text-[#b4e065] inline-flex items-center gap-1"
                            title="Deletion protected"
                            aria-label="Deletion protected"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>

                      {isMine && (
                        <div className="mt-2.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-pressed={isProtected}
                            onClick={() => {
                              const next = !isProtected;
                              onToggleProtect(video.id, next);
                              onToast(
                                next
                                  ? 'Deletion protection enabled.'
                                  : 'Protection disabled. This reel can now be deleted.'
                              );
                            }}
                            className="px-2 py-1 rounded-[5px] border border-[#dddfd5] dark:border-[#2e332a] text-[10px] font-semibold text-[#4c5345] dark:text-[#b8bfb0] hover:bg-[#e4e8da] dark:hover:bg-[#23291f] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                          >
                            {isProtected ? (
                              <>
                                <ShieldCheck className="w-3 h-3 text-[#53702d] dark:text-[#d9fb76]" />
                                <span>Protected</span>
                              </>
                            ) : (
                              <>
                                <ShieldOff className="w-3 h-3" />
                                <span>Protect</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            aria-disabled={isProtected}
                            onClick={() => handleRequestDelete(video, isProtected, isMine)}
                            className={`px-2 py-1 rounded-[5px] border border-[#dddfd5] dark:border-[#2e332a] text-[10px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                              isProtected
                                ? 'text-[#a34032]/55 dark:text-[#fc6846]/50 cursor-not-allowed'
                                : 'text-[#a34032] dark:text-[#fc6846] hover:bg-red-50 dark:hover:bg-red-500/10'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Upload Reel Dialog */}
      {uploadOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-reel-dialog-title"
          className="fixed inset-0 z-50 bg-[#20251e]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-[460px] rounded-[18px] bg-[#f6f5f0] dark:bg-[#171a15] border border-[#dddfd5] dark:border-[#2d3229] p-6 sm:p-7 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="upload-reel-dialog-title"
                  className="font-display text-2xl font-semibold tracking-tight text-[#20251e] dark:text-[#f3f4ee]"
                >
                  Put it in the feed.
                </h2>
                <p className="text-xs text-[#73796e] dark:text-[#9aa193] mt-1 leading-relaxed">
                  Your reel will appear in All reels immediately as {currentUserName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                aria-label="Close upload dialog"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#73796e] hover:bg-[#e5e8dc] dark:hover:bg-[#242921]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee]">
                  Reel title
                </span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Give your story a name"
                  className="w-full px-3.5 py-2.5 rounded-[8px] border border-[#dddfd5] dark:border-[#2e332a] bg-white dark:bg-[#0f120e] text-sm text-[#20251e] dark:text-[#f3f4ee] focus:outline-none focus:border-[#688d1c]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee]">
                  Video file
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept="video/*"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full px-3 py-2 rounded-[8px] border border-[#dddfd5] dark:border-[#2e332a] bg-white dark:bg-[#0f120e] text-xs text-[#20251e] dark:text-[#f3f4ee] file:mr-3 file:px-3 file:py-1.5 file:rounded-[6px] file:border-0 file:bg-[#20251e] dark:file:bg-[#d9fb76] file:text-white dark:file:text-[#181d15] file:text-xs file:font-semibold"
                />
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[#3b4236] dark:text-[#c7cec0] leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadProtected}
                  onChange={(e) => setUploadProtected(e.target.checked)}
                  className="mt-0.5 accent-[#53702d]"
                />
                <span>
                  Protect this reel from deletion. You must turn protection off before deleting it.
                </span>
              </label>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="px-4 py-2.5 rounded-[9px] border border-[#dddfd5] dark:border-[#2e332a] text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee] hover:bg-[#e9ecdf] dark:hover:bg-[#23291f]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploadSubmitting}
                  className="px-4 py-2.5 rounded-[9px] bg-[#20251e] dark:bg-[#d9fb76] hover:bg-[#39442d] dark:hover:bg-[#c8eb62] text-white dark:text-[#181d15] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span>{uploadSubmitting ? 'Publishing...' : 'Publish reel'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-reel-dialog-title"
          className="fixed inset-0 z-50 bg-[#20251e]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-[420px] rounded-[18px] bg-[#f6f5f0] dark:bg-[#171a15] border border-[#dddfd5] dark:border-[#2d3229] p-6 shadow-2xl space-y-3">
            <h2
              id="delete-reel-dialog-title"
              className="font-display text-xl font-semibold text-[#20251e] dark:text-[#f3f4ee]"
            >
              Delete this reel?
            </h2>
            <p className="text-xs text-[#73796e] dark:text-[#9aa193] leading-relaxed">
              &ldquo;{pendingDelete.title}&rdquo; will be removed from All reels and Trending. This
              action cannot be undone.
            </p>
            <div className="pt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2.5 rounded-[9px] border border-[#dddfd5] dark:border-[#2e332a] text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee]"
              >
                Keep reel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2.5 rounded-[9px] bg-[#bd392d] hover:bg-[#a62f24] text-white text-xs font-semibold disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete reel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Dialog */}
      {previewEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-reel-dialog-title"
          className="fixed inset-0 z-50 bg-[#20251e]/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-[640px] rounded-[18px] bg-[#f6f5f0] dark:bg-[#171a15] border border-[#dddfd5] dark:border-[#2d3229] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="preview-reel-dialog-title"
                  className="font-display text-xl font-semibold text-[#20251e] dark:text-[#f3f4ee] truncate"
                >
                  {previewEntry.video.title}
                </h2>
                <p className="text-xs text-[#73796e] dark:text-[#9aa193] mt-0.5">
                  By {previewEntry.video.authorName} · {previewEntry.video.authorHandle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideoId(null)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#73796e] hover:bg-[#e5e8dc] dark:hover:bg-[#242921] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-[12px] overflow-hidden bg-[#161b15] max-h-[60vh] flex items-center justify-center">
              {previewEntry.video.mediaType === 'video' && previewEntry.video.mediaUrl ? (
                <video
                  src={previewEntry.video.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[60vh] object-contain"
                />
              ) : (
                <MediaThumb
                  src={previewEntry.video.thumbnailUrl || previewEntry.video.mediaUrl}
                  alt={previewEntry.video.title}
                  className="w-full max-h-[60vh] object-contain"
                />
              )}
            </div>

            {previewEntry.video.caption && (
              <p className="text-xs text-[#4b5246] dark:text-[#c5ccbe] leading-relaxed">
                {previewEntry.video.caption}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onToggleLike(previewEntry.video)}
                className={`px-4 py-2 rounded-[9px] text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                  likedIds.has(previewEntry.video.id)
                    ? 'bg-[#fc6846]/15 border-[#fc6846]/40 text-[#b83f23] dark:text-[#fc876b]'
                    : 'border-[#dddfd5] dark:border-[#2e332a] text-[#20251e] dark:text-[#f3f4ee] hover:bg-[#e9ecdf] dark:hover:bg-[#23291f]'
                }`}
              >
                <Heart
                  className={`w-3.5 h-3.5 ${
                    likedIds.has(previewEntry.video.id) ? 'fill-current' : ''
                  }`}
                />
                <span>
                  {likedIds.has(previewEntry.video.id) ? 'Liked' : 'Like reel'} (
                  {formatCompactCount(previewEntry.video.likesCount)})
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const id = previewEntry.video.id;
                  setPreviewVideoId(null);
                  onOpenInFeed(id);
                }}
                className="px-4 py-2 rounded-[9px] bg-[#20251e] dark:bg-[#d9fb76] text-white dark:text-[#181d15] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Open in Feed</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const v = previewEntry.video;
                  setPreviewVideoId(null);
                  onOpenMessages({
                    name: v.authorName,
                    handle: v.authorHandle,
                    avatarUrl: v.authorAvatar,
                    video: v,
                  });
                }}
                className="px-4 py-2 rounded-[9px] border border-[#dddfd5] dark:border-[#2e332a] text-xs font-semibold text-[#20251e] dark:text-[#f3f4ee] inline-flex items-center gap-1.5 hover:bg-[#e9ecdf] dark:hover:bg-[#23291f]"
              >
                <MessageSquareText className="w-3.5 h-3.5" />
                <span>Message</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const uid = previewEntry.video.authorId;
                  setPreviewVideoId(null);
                  onOpenCreator(uid);
                }}
                className="ml-auto px-3 py-2 rounded-[9px] text-xs font-semibold text-[#73796e] dark:text-[#9aa193] hover:text-[#20251e] dark:hover:text-[#f3f4ee] inline-flex items-center gap-1"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Profile</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
