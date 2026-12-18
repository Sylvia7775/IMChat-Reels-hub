import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Heart,
  Loader2,
  MessageSquareText,
  Play,
  RefreshCw,
  Video,
} from 'lucide-react';
import { CreatorItem, VideoItem, formatCompactCount } from '../data/showcase';
import { buildImchatMessageUrl } from '../lib/imchat';
import { MediaThumb } from './MediaThumb';

interface ProfileViewProps {
  creator: CreatorItem;
  isOwnProfile: boolean;
  isSignedIn: boolean;
  isGuest?: boolean;
  canUploadAvatar?: boolean;
  isFollowing: boolean;
  imchatBaseUrl?: string;
  videos: VideoItem[];
  likedVideos: VideoItem[];
  savedVideos: VideoItem[];
  onBack?: () => void;
  onToggleFollow: (creatorId: string, handle: string) => void;
  onSelectVideo: (video: VideoItem) => void;
  onSaveProfile: (
    displayName: string,
    handle: string,
    bio: string,
    profileImage?: string
  ) => Promise<void>;
  onUploadAvatar: (file: File, targetUid: string) => Promise<string>;
  onSyncImchatMedia?: () => Promise<void>;
  onSignInClick: () => void;
  onSignOutClick: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  creator,
  isOwnProfile,
  isSignedIn,
  isGuest = false,
  canUploadAvatar = true,
  isFollowing,
  imchatBaseUrl,
  videos,
  likedVideos,
  savedVideos,
  onBack,
  onToggleFollow,
  onSelectVideo,
  onSaveProfile,
  onUploadAvatar,
  onSyncImchatMedia,
  onSignInClick,
  onSignOutClick,
}) => {
  const [activeTab, setActiveTab] = useState<'videos' | 'liked' | 'saved'>('videos');
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(creator.displayName);
  const [draftHandle, setDraftHandle] = useState(creator.handle);
  const [draftBio, setDraftBio] = useState(creator.bio);
  const [draftAvatar, setDraftAvatar] = useState(creator.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftName(creator.displayName);
    setDraftHandle(creator.handle);
    setDraftBio(creator.bio);
    setDraftAvatar(creator.avatarUrl);
    setAvatarError(null);
  }, [creator.uid, creator.displayName, creator.handle, creator.bio, creator.avatarUrl]);

  const displayedVideos =
    activeTab === 'videos' ? videos : activeTab === 'liked' ? likedVideos : savedVideos;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuest && draftName.trim().length < 2) {
      setAvatarError('Guest name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await onSaveProfile(draftName, draftHandle, draftBio, draftAvatar);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    if (!onSyncImchatMedia) return;
    setSyncing(true);
    try {
      await onSyncImchatMedia();
    } finally {
      setSyncing(false);
    }
  };

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(null);
    setUploadingAvatar(true);
    try {
      const nextUrl = await onUploadAvatar(file, creator.uid);
      setDraftAvatar(nextUrl);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Failed to upload profile image.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const showCameraUpload = isOwnProfile || canUploadAvatar;
  const topIdentityLabel = isGuest ? creator.displayName : creator.handle || creator.displayName;

  return (
    <div className="w-full max-w-3xl mx-auto px-4 pt-4 pb-24 lg:pb-10 space-y-6">
      {/* Top Bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="font-display text-base font-bold text-white">
            {topIdentityLabel}
          </span>
          {isGuest && (
            <span className="px-2 py-0.5 rounded-md bg-white/10 text-[11px] font-semibold text-white/75">
              Guest
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isOwnProfile && isSignedIn && !isGuest && onSyncImchatMedia && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#D946EF] ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync imchat'}</span>
            </button>
          )}

          {isOwnProfile && isSignedIn && (
            <button
              type="button"
              onClick={onSignOutClick}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/85"
            >
              Sign out
            </button>
          )}
        </div>
      </div>

      {/* Profile Hero */}
      <div className="bg-[#14141B] border border-white/10 rounded-3xl p-6 text-center space-y-5">
        <div className="flex flex-col items-center gap-3">
          <div className="relative inline-block">
            <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-[#9B1FE8] p-0.5 bg-[#09090D]">
              <MediaThumb
                src={creator.avatarUrl}
                alt={creator.displayName}
                fallbackLabel={creator.displayName}
                className="w-full h-full rounded-full object-cover"
              />
            </div>

            {showCameraUpload && (
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarFileInputRef.current?.click()}
                aria-label="Upload profile image with camera"
                title="Upload different profile image"
                className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] border-2 border-[#14141B] text-white flex items-center justify-center shadow-lg transition-colors disabled:opacity-60"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>
            )}

            <input
              ref={avatarFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarFileSelected}
              className="hidden"
            />
          </div>

          {avatarError && (
            <p className="text-xs text-red-300 bg-red-500/15 border border-red-500/30 rounded-xl px-3 py-1.5">
              {avatarError}
            </p>
          )}

          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-white">
              {creator.displayName}
            </h2>
            <p className="text-xs text-white/60">
              {isGuest ? (
                <>Identified by Name · {creator.category}</>
              ) : (
                <>
                  {creator.handle} <span aria-hidden="true">·</span> {creator.category}
                </>
              )}
            </p>
          </div>
          {creator.bio && (
            <p className="text-sm text-white/75 max-w-md">{creator.bio}</p>
          )}
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-3 gap-4 max-w-sm mx-auto pt-1">
          <div>
            <p className="font-display text-xl font-bold text-white tabular-nums">
              {formatCompactCount(creator.followersCount)}
            </p>
            <p className="text-xs text-white/55">Followers</p>
          </div>
          <div>
            <p className="font-display text-xl font-bold text-white tabular-nums">
              {formatCompactCount(creator.followingCount)}
            </p>
            <p className="text-xs text-white/55">Following</p>
          </div>
          <div>
            <p className="font-display text-xl font-bold text-white tabular-nums">
              {formatCompactCount(creator.likesCount)}
            </p>
            <p className="text-xs text-white/55">Liked</p>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="flex items-center justify-center gap-3 flex-wrap">
          {isOwnProfile ? (
            isSignedIn || isGuest ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(creator.displayName);
                    setDraftHandle(creator.handle);
                    setDraftBio(creator.bio);
                    setDraftAvatar(creator.avatarUrl);
                    setEditing((v) => !v);
                  }}
                  className="px-6 py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>{editing ? 'Cancel Edit' : 'Edit Profile'}</span>
                </button>
                {isGuest && (
                  <button
                    type="button"
                    onClick={onSignInClick}
                    className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-white text-sm font-semibold transition-colors"
                  >
                    Sign in / Sign up
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onSignInClick}
                className="px-7 py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors"
              >
                Sign in / Sign up
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                onClick={() => onToggleFollow(creator.uid, creator.handle)}
                className={`px-8 py-2.5 rounded-full text-sm font-semibold transition-colors ${
                  isFollowing
                    ? 'bg-white/12 text-white hover:bg-white/20'
                    : 'bg-[#9B1FE8] text-white hover:bg-[#AD38F5]'
                }`}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
              <a
                href={buildImchatMessageUrl({
                  baseUrl: imchatBaseUrl,
                  recipientHandle: creator.handle,
                  recipientName: creator.displayName,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="px-6 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <MessageSquareText className="w-4 h-4 text-[#D946EF]" />
                <span>Message</span>
              </a>
            </>
          )}
        </div>

        {/* Inline Edit Form */}
        {editing && (
          <form
            onSubmit={handleSave}
            className="pt-4 border-t border-white/10 text-left space-y-3 max-w-md mx-auto"
          >
            <div>
              <label htmlFor="prof-name" className="block text-xs text-white/65 mb-1">
                {isGuest ? 'Your Name (Required)' : 'Display Name'}
              </label>
              <input
                id="prof-name"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#9B1FE8]"
              />
            </div>

            {!isGuest && (
              <div>
                <label htmlFor="prof-handle" className="block text-xs text-white/65 mb-1">
                  Handle (permanently linked)
                </label>
                <input
                  id="prof-handle"
                  type="text"
                  maxLength={40}
                  value={draftHandle}
                  readOnly
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0D12]/60 border border-white/10 text-sm text-white/55 cursor-not-allowed focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="prof-avatar" className="block text-xs text-white/65 mb-1">
                Profile Photo (Upload with Camera or Paste URL)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="prof-avatar"
                  type="text"
                  maxLength={1000}
                  value={draftAvatar}
                  onChange={(e) => setDraftAvatar(e.target.value)}
                  placeholder="https://www.imchat.im/avatars/..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0D0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#9B1FE8]"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0"
                >
                  <Camera className="w-4 h-4 text-[#D946EF]" />
                  <span>{uploadingAvatar ? 'Uploading...' : 'Camera'}</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="prof-bio" className="block text-xs text-white/65 mb-1">
                Bio
              </label>
              <textarea
                id="prof-bio"
                rows={2}
                maxLength={240}
                value={draftBio}
                onChange={(e) => setDraftBio(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0D12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#9B1FE8] resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving || uploadingAvatar}
              className="w-full py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </form>
        )}
      </div>

      {/* Tabs: Videos | Liked | Saved */}
      <div className="flex items-center border-b border-white/10">
        {(
          [
            { id: 'videos', label: 'Videos', icon: Video },
            { id: 'liked', label: 'Liked', icon: Heart },
            { id: 'saved', label: 'Saved', icon: Bookmark },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors ${
              activeTab === id
                ? 'text-white border-[#9B1FE8]'
                : 'text-white/50 border-transparent hover:text-white/80'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 3-Column Video Grid */}
      {displayedVideos.length === 0 ? (
        <div className="py-16 text-center text-sm text-white/50">
          No reels in this tab yet.
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
          {displayedVideos.map((vid) => (
            <button
              key={vid.id}
              type="button"
              onClick={() => onSelectVideo(vid)}
              className="group relative aspect-[9/16] rounded-2xl overflow-hidden bg-[#14141B] border border-white/10 text-left"
            >
              {vid.mediaType === 'video' ? (
                <video
                  src={vid.mediaUrl}
                  poster={vid.thumbnailUrl || undefined}
                  muted
                  playsInline
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <MediaThumb
                  src={vid.mediaUrl}
                  alt={vid.title}
                  fallbackLabel={vid.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
              <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 text-[11px] text-white font-medium">
                <span className="truncate">{vid.title}</span>
                <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0 text-white/85">
                  <Play className="w-3 h-3 fill-white" />
                  {formatCompactCount(vid.likesCount)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
