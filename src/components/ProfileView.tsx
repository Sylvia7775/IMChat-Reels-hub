import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Heart,
  Loader2,
  MessageSquareText,
  Moon,
  Play,
  RefreshCw,
  Settings,
  Sun,
  Video,
} from 'lucide-react';
import { CreatorItem, VideoItem, formatCompactCount } from '../data/showcase';
import { MediaThumb } from './MediaThumb';

export interface ProfileSavePayload {
  displayName: string;
  handle: string;
  bio: string;
  profileImage?: string;
  email?: string;
  location?: string;
  zipCode?: string;
}

interface ProfileViewProps {
  creator: CreatorItem;
  isOwnProfile: boolean;
  isSignedIn: boolean;
  canUploadAvatar?: boolean;
  isFollowing: boolean;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  videos: VideoItem[];
  likedVideos: VideoItem[];
  savedVideos: VideoItem[];
  onBack?: () => void;
  onToggleFollow: (creatorId: string, handle: string) => void;
  onSelectVideo: (video: VideoItem) => void;
  onSaveProfile: (payload: ProfileSavePayload) => Promise<void>;
  onUploadAvatar: (file: File, targetUid: string) => Promise<string>;
  onUploadCover?: (file: File, targetUid: string) => Promise<string>;
  onSyncImchatMedia?: () => Promise<void>;
  onOpenMessages?: (recipient: { name: string; handle: string; avatarUrl?: string }) => void;
  onSignInClick: () => void;
  onSignOutClick: () => void;
}

interface DraftState {
  displayName: string;
  handle: string;
  email: string;
  password: string;
  location: string;
  zipCode: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
}

function getDraftStorageKey(uid: string): string {
  return `imchat_profile_draft_${uid || 'local_user'}`;
}

function loadStoredDraft(uid: string): Partial<DraftState> | null {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(uid));
    if (!raw) return null;
    return JSON.parse(raw) as Partial<DraftState>;
  } catch {
    return null;
  }
}

function saveStoredDraft(uid: string, draft: DraftState): void {
  try {
    const toStore: Partial<DraftState> = {
      displayName: draft.displayName,
      handle: draft.handle,
      email: draft.email,
      location: draft.location,
      zipCode: draft.zipCode,
      bio: draft.bio,
    };
    if (draft.avatarUrl && !draft.avatarUrl.startsWith('data:')) {
      toStore.avatarUrl = draft.avatarUrl;
    }
    localStorage.setItem(getDraftStorageKey(uid), JSON.stringify(toStore));
  } catch {
    // ignore storage quota errors
  }
}

function clearStoredDraft(uid: string): void {
  try {
    localStorage.removeItem(getDraftStorageKey(uid));
  } catch {
    // ignore
  }
}

function formatReadableUserId(uid: string): string {
  if (!uid || uid === 'local_user' || uid === 'guest_profile') return '22200';
  if (uid.length <= 12) return uid;
  return `${uid.slice(0, 6)}…${uid.slice(-4)}`;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  creator,
  isOwnProfile,
  isSignedIn,
  canUploadAvatar = true,
  isFollowing,
  theme = 'dark',
  onToggleTheme,
  videos,
  likedVideos,
  savedVideos,
  onBack,
  onToggleFollow,
  onSelectVideo,
  onSaveProfile,
  onUploadAvatar,
  onUploadCover,
  onSyncImchatMedia,
  onOpenMessages,
  onSignInClick,
  onSignOutClick,
}) => {
  const [activeTab, setActiveTab] = useState<'videos' | 'liked' | 'saved'>('videos');
  const [editing, setEditing] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const dirtyRef = useRef(false);
  const lastUidRef = useRef<string>(creator.uid);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);

  const buildInitialDraft = (target: CreatorItem): DraftState => {
    const saved = isOwnProfile ? loadStoredDraft(target.uid) : null;
    return {
      displayName: saved?.displayName ?? target.displayName,
      handle: saved?.handle ?? target.handle,
      email: saved?.email ?? target.email ?? '',
      password: '',
      location: saved?.location ?? target.location ?? '',
      zipCode: saved?.zipCode ?? target.zipCode ?? '',
      bio: saved?.bio ?? target.bio ?? '',
      avatarUrl: saved?.avatarUrl ?? target.avatarUrl,
      coverUrl: target.coverUrl,
    };
  };

  const [draft, setDraft] = useState<DraftState>(() => buildInitialDraft(creator));

  // Only reset draft when switching to a different user profile or when NOT actively editing
  useEffect(() => {
    const switchedUser = lastUidRef.current !== creator.uid;
    if (switchedUser) {
      lastUidRef.current = creator.uid;
      dirtyRef.current = false;
      setEditing(false);
      setFeedbackError(null);
      setSaveSuccess(null);
      setDraft(buildInitialDraft(creator));
      return;
    }

    if (!editing && !dirtyRef.current) {
      const saved = isOwnProfile ? loadStoredDraft(creator.uid) : null;
      setDraft({
        displayName: saved?.displayName ?? creator.displayName,
        handle: saved?.handle ?? creator.handle,
        email: saved?.email ?? creator.email ?? '',
        password: '',
        location: saved?.location ?? creator.location ?? '',
        zipCode: saved?.zipCode ?? creator.zipCode ?? '',
        bio: saved?.bio ?? creator.bio ?? '',
        avatarUrl: creator.avatarUrl,
        coverUrl: creator.coverUrl,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    creator.uid,
    creator.displayName,
    creator.handle,
    creator.email,
    creator.location,
    creator.zipCode,
    creator.bio,
    creator.avatarUrl,
    creator.coverUrl,
    editing,
    isOwnProfile,
  ]);

  const updateField = <K extends keyof DraftState>(key: K, value: DraftState[K]) => {
    dirtyRef.current = true;
    setFeedbackError(null);
    setSaveSuccess(null);
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (isOwnProfile) {
        saveStoredDraft(creator.uid, next);
      }
      return next;
    });
  };

  const displayedVideos =
    activeTab === 'videos' ? videos : activeTab === 'liked' ? likedVideos : savedVideos;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.displayName.trim();
    if (!trimmedName) {
      setFeedbackError('Please enter your name.');
      return;
    }
    setFeedbackError(null);
    setSaveSuccess(null);
    setSaving(true);
    try {
      await onSaveProfile({
        displayName: trimmedName,
        handle: draft.handle.trim(),
        bio: draft.bio.trim(),
        profileImage: draft.avatarUrl || creator.avatarUrl,
        email: draft.email.trim(),
        location: draft.location.trim(),
        zipCode: draft.zipCode.trim(),
      });
      dirtyRef.current = false;
      clearStoredDraft(creator.uid);
      setEditing(false);
      setSaveSuccess('Profile saved.');
      window.setTimeout(() => setSaveSuccess(null), 2600);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    dirtyRef.current = false;
    clearStoredDraft(creator.uid);
    setDraft({
      displayName: creator.displayName,
      handle: creator.handle,
      email: creator.email || '',
      password: '',
      location: creator.location || '',
      zipCode: creator.zipCode || '',
      bio: creator.bio || '',
      avatarUrl: creator.avatarUrl,
      coverUrl: creator.coverUrl,
    });
    setFeedbackError(null);
    setEditing(false);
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
    setFeedbackError(null);
    setUploadingAvatar(true);
    try {
      const nextUrl = await onUploadAvatar(file, creator.uid);
      setDraft((prev) => ({ ...prev, avatarUrl: nextUrl }));
      setSaveSuccess('Photo uploaded.');
      window.setTimeout(() => setSaveSuccess(null), 2200);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to upload profile photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedbackError(null);
    setUploadingCover(true);
    try {
      const uploader = onUploadCover || onUploadAvatar;
      const nextCoverUrl = await uploader(file, creator.uid);
      setDraft((prev) => ({ ...prev, coverUrl: nextCoverUrl }));
      setSaveSuccess('Profile cover updated.');
      window.setTimeout(() => setSaveSuccess(null), 2200);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to upload profile cover.');
    } finally {
      setUploadingCover(false);
    }
  };

  const showCameraUpload = isOwnProfile || canUploadAvatar;
  const shownAvatar = draft.avatarUrl || creator.avatarUrl;
  const shownCover = draft.coverUrl || creator.coverUrl || shownAvatar;
  const hasCustomCover = Boolean(shownCover && shownCover !== shownAvatar);
  const shownName = (editing ? draft.displayName : creator.displayName) || creator.displayName || 'User';
  const shownLocation = (editing ? draft.location : creator.location) || '';
  const shownHandle = (editing ? draft.handle : creator.handle) || '';
  const readableUserId = useMemo(() => formatReadableUserId(creator.uid), [creator.uid]);

  return (
    <div className="w-full max-w-2xl mx-auto px-0 sm:px-4 pt-0 sm:pt-4 pb-24 lg:pb-12 space-y-5">
      {/* Main Screenshot-Style Profile & Settings Card */}
      <div className="bg-white dark:bg-[#14141B] sm:rounded-[30px] overflow-hidden border-b sm:border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-none">
        {/* Appearance-Aware Gradient Cover Banner */}
        <div
          className="relative h-44 sm:h-52 overflow-hidden"
          style={{
            background:
              'linear-gradient(135deg, var(--app-gradient-from, #6B21A8) 0%, var(--app-gradient-via, #8B2FA8) 55%, var(--app-gradient-to, #A855C8) 100%)',
          }}
        >
          {shownCover ? (
            <img
              src={shownCover}
              alt=""
              aria-hidden="true"
              className={`w-full h-full object-cover object-center ${
                hasCustomCover ? 'opacity-100' : 'grayscale opacity-55 scale-105'
              }`}
            />
          ) : null}
          <div
            className="absolute inset-0"
            style={{
              background: hasCustomCover
                ? 'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.12) 55%, rgba(0,0,0,0.35) 100%)'
                : 'linear-gradient(135deg, color-mix(in srgb, var(--app-gradient-from, #6B21A8) 82%, transparent) 0%, color-mix(in srgb, var(--app-gradient-via, #8B2FA8) 72%, transparent) 55%, color-mix(in srgb, var(--app-gradient-to, #A855C8) 82%, transparent) 100%)',
            }}
          />

          {/* Banner Top Bar: Back | PROFILE | Settings Gear */}
          <div className="absolute top-0 inset-x-0 flex items-center justify-between px-4 py-3.5">
            <div className="flex items-center gap-2 min-w-[40px]">
              {onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back"
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              ) : (
                <span className="text-xs font-bold tracking-wide text-white/95 px-2">imchat</span>
              )}
            </div>

            <h1 className="font-display text-sm sm:text-base font-bold tracking-[0.18em] text-white uppercase">
              PROFILE
            </h1>

            <div className="flex items-center justify-end gap-1.5 min-w-[40px]">
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={() => {
                    if (editing) {
                      handleCancelEdit();
                    } else {
                      setFeedbackError(null);
                      setSaveSuccess(null);
                      setEditing(true);
                    }
                  }}
                  aria-label={editing ? 'Close profile settings' : 'Open profile settings'}
                  title={editing ? 'Close settings' : 'Profile settings'}
                  className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                    editing
                      ? 'bg-white text-[#7B2B9E] shadow-md'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  <Settings className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>

          {/* Bottom-Right Cover Camera Icon (uploads profile cover image) */}
          {showCameraUpload && (
            <>
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverFileInputRef.current?.click()}
                aria-label="Upload profile cover photo"
                title="Upload profile cover photo"
                className="absolute bottom-3 right-3.5 w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 border border-white/60 text-white flex items-center justify-center backdrop-blur-xs transition-colors disabled:opacity-60"
              >
                {uploadingCover ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
              </button>
              <input
                ref={coverFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleCoverFileSelected}
                className="hidden"
              />
            </>
          )}
        </div>

        {/* Overlapping Circular Avatar + Camera Button */}
        <div className="px-6 pb-6">
          <div className="flex flex-col items-center text-center -mt-14 sm:-mt-16 relative z-10">
            <div className="relative inline-block">
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#14141B] bg-white dark:bg-[#09090D] shadow-xl">
                <MediaThumb
                  src={shownAvatar}
                  alt={shownName}
                  fallbackLabel={shownName}
                  className="w-full h-full object-cover"
                />
              </div>

              {showCameraUpload && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                  aria-label="Upload avatar photo with camera"
                  title="Change profile photo"
                  className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] ring-2 ring-white dark:ring-[#14141B] text-white flex items-center justify-center shadow-lg transition-colors disabled:opacity-60"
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

            {/* Name & Subtitle (Uppercase clean style matching screenshot) */}
            <div className="mt-3.5 space-y-1">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-wider text-slate-900 dark:text-white uppercase">
                {shownName}
              </h2>
              <p className="text-[11px] font-semibold tracking-[0.2em] text-slate-400 dark:text-white/50 uppercase">
                {shownLocation ? shownLocation : shownHandle || 'USER'}
              </p>
              {shownLocation && shownHandle && (
                <p className="text-xs font-medium text-[#7B2B9E] dark:text-[#D946EF]">
                  {shownHandle}
                </p>
              )}
            </div>

            {/* Compact Metrics */}
            <div className="grid grid-cols-3 gap-6 max-w-xs w-full mx-auto mt-4 pt-2">
              <div>
                <p className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCompactCount(creator.followersCount)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-white/55">Followers</p>
              </div>
              <div>
                <p className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCompactCount(creator.followingCount)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-white/55">Following</p>
              </div>
              <div>
                <p className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatCompactCount(creator.likesCount)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-white/55">Liked</p>
              </div>
            </div>

            {/* Feedback Banner */}
            {feedbackError && (
              <p className="mt-4 w-full max-w-md text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-3.5 py-2">
                {feedbackError}
              </p>
            )}
            {saveSuccess && (
              <p className="mt-4 w-full max-w-md text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 rounded-xl px-3.5 py-2">
                {saveSuccess}
              </p>
            )}

            {/* Action Buttons */}
            <div className="mt-4 flex items-center justify-center gap-2.5 flex-wrap">
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (editing) {
                        handleCancelEdit();
                      } else {
                        setFeedbackError(null);
                        setSaveSuccess(null);
                        setEditing(true);
                      }
                    }}
                    className="px-5 py-2 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{editing ? 'Done Editing' : 'Edit Profile'}</span>
                  </button>

                  {isSignedIn && onSyncImchatMedia && (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleSync()}
                      className="px-4 py-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#8B2FA8] dark:text-[#D946EF] ${syncing ? 'animate-spin' : ''}`}
                      />
                      <span>{syncing ? 'Syncing...' : 'imchat'}</span>
                    </button>
                  )}

                  {isSignedIn ? (
                    <button
                      type="button"
                      onClick={onSignOutClick}
                      className="px-4 py-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs sm:text-sm font-semibold text-slate-700 dark:text-white/85"
                    >
                      Sign out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignInClick}
                      className="px-4 py-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
                    >
                      Sign in
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleFollow(creator.uid, creator.handle)}
                    className={`px-7 py-2 rounded-full text-sm font-semibold transition-colors ${
                      isFollowing
                        ? 'bg-slate-200 dark:bg-white/12 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-white/20'
                        : 'bg-[#8B2FA8] text-white hover:bg-[#9B1FE8]'
                    }`}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMessages?.({
                        name: creator.displayName,
                        handle: creator.handle,
                        avatarUrl: creator.avatarUrl,
                      })
                    }
                    className="px-5 py-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageSquareText className="w-4 h-4 text-[#8B2FA8] dark:text-[#D946EF]" />
                    <span>Message</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Screenshot-Style Stacked Purple-Labeled Underlined Settings Rows */}
          {isOwnProfile && (
            <form onSubmit={handleSave} className="mt-7 pt-2 max-w-md mx-auto divide-y divide-slate-200 dark:divide-white/10">
              {editing && onToggleTheme && (
                <div className="py-3 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                    className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 border border-slate-200 dark:border-white/15 flex items-center justify-center transition-colors"
                  >
                    {theme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Moon className="w-4 h-4 text-[#7B2B9E]" />
                    )}
                  </button>
                </div>
              )}

              {/* Name */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-name"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Name
                </label>
                {editing ? (
                  <input
                    id="profile-field-name"
                    type="text"
                    required
                    maxLength={60}
                    value={draft.displayName}
                    onChange={(e) => updateField('displayName', e.target.value)}
                    placeholder="Enter your name"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="w-full text-left text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    {draft.displayName || creator.displayName || '—'}
                  </button>
                )}
              </div>

              {/* Handle */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-handle"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Handle
                </label>
                {editing ? (
                  <input
                    id="profile-field-handle"
                    type="text"
                    maxLength={40}
                    value={draft.handle}
                    onChange={(e) => updateField('handle', e.target.value)}
                    placeholder="@your_handle"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="w-full text-left text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    {draft.handle || creator.handle || '@user'}
                  </button>
                )}
              </div>

              {/* Email */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-email"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Email
                </label>
                {editing ? (
                  <input
                    id="profile-field-email"
                    type="email"
                    maxLength={200}
                    value={draft.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="w-full text-left text-sm font-semibold text-slate-900 dark:text-white truncate"
                  >
                    {draft.email || creator.email || 'Add email'}
                  </button>
                )}
              </div>

              {/* Password */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-password"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Password
                </label>
                <div className="flex items-center justify-between gap-2">
                  {editing ? (
                    <input
                      id="profile-field-password"
                      type={showPassword ? 'text' : 'password'}
                      value={draft.password}
                      onChange={(e) => updateField('password', e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-transparent text-sm font-semibold tracking-wider text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-white/50 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="text-left text-sm font-semibold tracking-widest text-slate-900 dark:text-white"
                    >
                      {showPassword ? draft.password || 'Protected' : '••••••••'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="text-slate-400 hover:text-[#7B2B9E] dark:text-white/45 dark:hover:text-[#D946EF] shrink-0"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* User ID */}
              <div className="py-3.5">
                <span className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1">
                  User ID
                </span>
                <p className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                  {readableUserId}
                </p>
              </div>

              {/* Location */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-location"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Location
                </label>
                {editing ? (
                  <input
                    id="profile-field-location"
                    type="text"
                    maxLength={80}
                    value={draft.location}
                    onChange={(e) => updateField('location', e.target.value)}
                    placeholder="City or region (e.g. New York)"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="w-full text-left text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    {draft.location || creator.location || 'Add location'}
                  </button>
                )}
              </div>

              {/* Zip Code */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-zip"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                >
                  Zip Code
                </label>
                {editing ? (
                  <input
                    id="profile-field-zip"
                    type="text"
                    maxLength={20}
                    value={draft.zipCode}
                    onChange={(e) => updateField('zipCode', e.target.value)}
                    placeholder="08817"
                    className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none tabular-nums"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="w-full text-left text-sm font-semibold text-slate-900 dark:text-white tabular-nums"
                  >
                    {draft.zipCode || creator.zipCode || '08817'}
                  </button>
                )}
              </div>

              {/* Bio (shown while editing or when populated) */}
              {(editing || creator.bio) && (
                <div className="py-3.5">
                  <label
                    htmlFor="profile-field-bio"
                    className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#D946EF] mb-1"
                  >
                    Bio
                  </label>
                  {editing ? (
                    <textarea
                      id="profile-field-bio"
                      rows={2}
                      maxLength={240}
                      value={draft.bio}
                      onChange={(e) => updateField('bio', e.target.value)}
                      placeholder="Write a short bio..."
                      className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none resize-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="w-full text-left text-sm font-medium text-slate-700 dark:text-white/80"
                    >
                      {creator.bio}
                    </button>
                  )}
                </div>
              )}

              {/* Save / Cancel Controls */}
              {editing && (
                <div className="pt-5 pb-1 flex items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={saving || uploadingAvatar}
                    className="flex-1 py-2.5 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-md transition-colors disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" />
                    <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="px-5 py-2.5 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-700 dark:text-white/85 text-sm font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>

      {/* Tabs: Videos | Liked | Saved */}
      <div className="px-4 sm:px-0 space-y-4">
        <div className="flex items-center border-b border-slate-200 dark:border-white/10">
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
                  ? 'text-slate-900 dark:text-white border-[#8B2FA8]'
                  : 'text-slate-500 dark:text-white/50 border-transparent hover:text-slate-800 dark:hover:text-white/80'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* 3-Column Video Grid */}
        {displayedVideos.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-white/50">
            No videos in this tab yet.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5">
            {displayedVideos.map((vid) => (
              <button
                key={vid.id}
                type="button"
                onClick={() => onSelectVideo(vid)}
                className="group relative aspect-[9/16] rounded-2xl overflow-hidden bg-slate-200 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-left"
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
    </div>
  );
};
