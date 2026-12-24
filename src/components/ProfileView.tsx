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
  ShieldAlert,
  Sun,
  Video,
  X,
} from 'lucide-react';
import { CreatorItem, VideoItem, formatCompactCount } from '../data/showcase';
import {
  clearBackgroundAppState,
  isAppCacheEnabled,
  loadBackgroundAppState,
  setAppCacheEnabled,
} from '../lib/appCache';
import {
  APPEARANCE_COLORS,
  AppearanceColorId,
  getAppearanceColor,
} from '../lib/appearance';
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
  appearanceColor?: AppearanceColorId;
  onChangeAppearanceColor?: (next: AppearanceColorId) => void;
  isAdmin?: boolean;
  onOpenAdminAppearance?: () => void;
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
  canUploadAvatar = false,
  isFollowing,
  theme = 'dark',
  onToggleTheme,
  appearanceColor = 'imchat',
  onChangeAppearanceColor,
  isAdmin = false,
  onOpenAdminAppearance,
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
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const showCameraUpload = (isOwnProfile && isSignedIn) || canUploadAvatar;

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !showCameraUpload) return;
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
    if (!file || !showCameraUpload) return;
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

  const shownAvatar = draft.avatarUrl || creator.avatarUrl;
  const shownCover = draft.coverUrl || creator.coverUrl || shownAvatar;
  const hasCustomCover = Boolean(shownCover && shownCover !== shownAvatar);
  const shownName = (editing ? draft.displayName : creator.displayName) || creator.displayName || 'User';
  const shownLocation = (editing ? draft.location : creator.location) || '';
  const shownHandle = (editing ? draft.handle : creator.handle) || '';
  const formattedHandle = shownHandle
    ? shownHandle.startsWith('@')
      ? shownHandle
      : `@${shownHandle}`
    : '';
  const readableUserId = useMemo(() => formatReadableUserId(creator.uid), [creator.uid]);
  const activeColorOption = useMemo(
    () => getAppearanceColor(appearanceColor),
    [appearanceColor]
  );

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  return (
    <div className="w-full max-w-2xl mx-auto px-0 sm:px-4 pt-0 sm:pt-4 pb-24 lg:pb-12 space-y-5">
      {/* Main Screenshot-Style Profile & Settings Card */}
      <div className="bg-white dark:bg-[#131116] sm:rounded-[30px] overflow-hidden border-b sm:border border-slate-200 dark:border-white/8 shadow-sm dark:shadow-none">
        {/* Appearance-Aware Gradient Cover Banner */}
        <div
          className="relative h-44 sm:h-52 overflow-hidden"
          style={{
            background:
              'linear-gradient(120deg, var(--app-gradient-from, #F4649A) 0%, var(--app-gradient-via, #F472B6) 50%, var(--app-gradient-to, #F9D67A) 100%)',
          }}
        >
          {shownCover ? (
            <img
              src={shownCover}
              alt=""
              aria-hidden="true"
              className={`w-full h-full object-cover object-center ${
                hasCustomCover ? 'opacity-100' : 'grayscale opacity-45 scale-105'
              }`}
            />
          ) : null}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(120deg, var(--app-gradient-from, #F4649A) 0%, var(--app-gradient-via, #F472B6) 52%, var(--app-gradient-to, #F9D67A) 100%)',
              opacity: hasCustomCover ? 0.68 : 0.84,
            }}
          />

          {/* Banner Top Bar: imchat | PROFILE | Settings Gear */}
          <div className="absolute top-0 inset-x-0 flex items-center justify-between px-4 py-3.5">
            <div className="flex items-center gap-2 min-w-[48px]">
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
                <span className="text-sm font-semibold tracking-wide text-white/95 px-1.5 drop-shadow-xs">
                  imchat
                </span>
              )}
            </div>

            <h1 className="font-display text-sm sm:text-base font-bold tracking-[0.2em] text-white uppercase drop-shadow-xs">
              PROFILE
            </h1>

            <div className="flex items-center justify-end gap-1.5 min-w-[48px]">
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Open profile settings"
                  title="Profile settings"
                  className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                    settingsOpen
                      ? 'bg-white shadow-md'
                      : 'bg-white/20 hover:bg-white/30 text-white'
                  }`}
                  style={settingsOpen ? { color: 'var(--app-accent, #8B2CF5)' } : undefined}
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
              {showCameraUpload ? (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                  aria-label="Change your profile avatar"
                  title="Tap to upload your profile avatar"
                  className="group relative block w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#131116] bg-white dark:bg-[#09090D] shadow-xl cursor-pointer focus-visible:outline-2 focus-visible:outline-[#9B1FE8] disabled:opacity-70"
                >
                  <MediaThumb
                    src={shownAvatar}
                    alt={shownName}
                    fallbackLabel={shownName}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                    <span className="text-[11px] font-semibold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                      {uploadingAvatar ? 'Uploading...' : 'Change'}
                    </span>
                  </span>
                </button>
              ) : (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#131116] bg-white dark:bg-[#09090D] shadow-xl">
                  <MediaThumb
                    src={shownAvatar}
                    alt={shownName}
                    fallbackLabel={shownName}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              {showCameraUpload && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarFileInputRef.current?.click()}
                  aria-label="Upload avatar photo with camera"
                  title="Change profile photo"
                  className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] ring-2 ring-white dark:ring-[#131116] text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105 disabled:opacity-60 cursor-pointer"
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

            {/* Name & Handle (Uppercase clean style matching screenshot) */}
            <div className="mt-3.5 space-y-1">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-wider text-slate-900 dark:text-white uppercase">
                {shownName}
              </h2>
              <p className="text-[11px] font-semibold tracking-[0.2em] text-slate-400 dark:text-white/50 uppercase">
                {formattedHandle || shownLocation || 'USER'}
              </p>
              {shownLocation && formattedHandle && (
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--app-accent, #8B2CF5)' }}
                >
                  {shownLocation}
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
            <div className="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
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
                    className="px-5 py-2.5 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{editing ? 'Done Editing' : 'Edit Profile'}</span>
                  </button>

                  {isSignedIn && onSyncImchatMedia && (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleSync()}
                      className="px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#242129] hover:bg-slate-200 dark:hover:bg-[#2F2B36] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#8B2FA8] dark:text-[#B845D4] ${syncing ? 'animate-spin' : ''}`}
                      />
                      <span>{syncing ? 'Syncing...' : 'imchat'}</span>
                    </button>
                  )}

                  {isSignedIn ? (
                    <button
                      type="button"
                      onClick={onSignOutClick}
                      className="px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#242129] hover:bg-slate-200 dark:hover:bg-[#2F2B36] text-xs sm:text-sm font-semibold text-slate-700 dark:text-white/95"
                    >
                      Sign out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignInClick}
                      className="px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#242129] hover:bg-slate-200 dark:hover:bg-[#2F2B36] text-xs sm:text-sm font-semibold text-slate-900 dark:text-white"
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
                    className={`px-7 py-2.5 rounded-full text-sm font-semibold transition-colors ${
                      isFollowing
                        ? 'bg-slate-200 dark:bg-white/12 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-white/20'
                        : 'text-white hover:opacity-90'
                    }`}
                    style={
                      !isFollowing
                        ? { backgroundColor: 'var(--app-accent, #8B2CF5)' }
                        : undefined
                    }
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
                    className="px-5 py-2.5 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageSquareText
                      className="w-4 h-4"
                      style={{ color: 'var(--app-accent, #8B2CF5)' }}
                    />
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

              {/* Profile Avatar Upload (visible while editing own profile) */}
              {editing && showCameraUpload && (
                <div className="py-3.5 space-y-2.5">
                  <span className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC]">
                    Profile Photo
                  </span>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full overflow-hidden border border-slate-200 dark:border-white/15 shrink-0 bg-slate-100 dark:bg-[#0D0D12]">
                      <MediaThumb
                        src={shownAvatar}
                        alt={shownName}
                        fallbackLabel={shownName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarFileInputRef.current?.click()}
                      className="px-4 py-2 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      {uploadingAvatar ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      <span>{uploadingAvatar ? 'Uploading...' : 'Upload Photo'}</span>
                    </button>
                  </div>
                  <input
                    type="url"
                    maxLength={1000}
                    value={draft.avatarUrl.startsWith('data:') ? '' : draft.avatarUrl}
                    onChange={(e) => updateField('avatarUrl', e.target.value)}
                    placeholder="Or paste an image URL (https://...)"
                    aria-label="Profile avatar image URL"
                    className="w-full bg-transparent text-xs font-medium text-slate-700 dark:text-white/80 placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none"
                  />
                </div>
              )}

              {/* Name */}
              <div className="py-3.5">
                <label
                  htmlFor="profile-field-name"
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                <span
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
                >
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
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                  className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                    className="block text-xs font-semibold text-[#7B2B9E] dark:text-[#C045DC] mb-1"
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
                    className="flex-1 py-2.5 rounded-full text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-md transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--app-accent, #8B2CF5)' }}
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
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-white/50 border-transparent hover:text-slate-800 dark:hover:text-white/80'
              }`}
              style={
                activeTab === id
                  ? { borderBottomColor: 'var(--app-accent, #8B2CF5)' }
                  : undefined
              }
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

      {/* Profile Settings Modal (opened via cover Settings gear icon) */}
      {isOwnProfile && settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setSettingsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Profile settings"
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-[28px] p-5 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: 'var(--app-accent, #8B2CF5)' }}
                >
                  <Settings className="w-4 h-4" />
                </span>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Profile Settings
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close profile settings"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 text-slate-700 dark:text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* App Appearance Row with Icon-Only Theme Toggle */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-white/10 text-indigo-500 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  {theme === 'dark' ? (
                    <Moon className="w-5 h-5" />
                  ) : (
                    <Sun className="w-5 h-5" />
                  )}
                </span>
                <span className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  App Appearance
                </span>
              </div>
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="w-10 h-10 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 border border-slate-200 dark:border-white/15 flex items-center justify-center transition-colors"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4 text-indigo-600" />
                  )}
                </button>
              )}
            </div>

            {/* App Appearance Color Swatches (same styles & colors as Admin Panel) */}
            <div className="rounded-3xl bg-slate-50/90 dark:bg-[#0E0E14] border border-slate-200/80 dark:border-white/10 p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  App Appearance Color
                </h3>
                <span
                  className="px-3 py-1 rounded-full text-[11px] font-bold text-white shadow-xs shrink-0"
                  style={{
                    background: `linear-gradient(90deg, ${activeColorOption.gradientFrom}, ${activeColorOption.accent})`,
                  }}
                >
                  {activeColorOption.badgeLabel}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-3">
                {APPEARANCE_COLORS.map((swatch) => {
                  const isActive = swatch.id === appearanceColor;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => onChangeAppearanceColor?.(swatch.id)}
                      className="flex flex-col items-center gap-1.5 group focus:outline-none"
                    >
                      <span
                        className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                          isActive
                            ? 'ring-2 ring-offset-2 ring-offset-slate-50 dark:ring-offset-[#0E0E14] shadow-lg'
                            : 'shadow-xs'
                        }`}
                        style={{
                          background: swatch.swatchStyle,
                          ...(isActive
                            ? ({ '--tw-ring-color': swatch.accent } as React.CSSProperties)
                            : {}),
                        }}
                      >
                        {isActive && (
                          <span className="w-6 h-6 rounded-full bg-slate-900/55 text-white flex items-center justify-center backdrop-blur-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        )}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          isActive
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-white/60'
                        }`}
                      >
                        {swatch.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* App Cache Row (shown inside App Appearance settings only) */}
            <ProfileAppCacheRow />

            {/* Admin-Only Link to App Appearance Page */}
            {isAdmin && onOpenAdminAppearance && (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  onOpenAdminAppearance();
                }}
                className="w-full py-2.5 px-4 rounded-2xl bg-slate-100 dark:bg-white/8 hover:bg-slate-200 dark:hover:bg-white/12 border border-slate-200 dark:border-white/10 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ShieldAlert className="w-4 h-4 text-[#B845D4]" />
                <span>Admin · App Appearance Page</span>
              </button>
            )}

            {/* Quick Actions */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setFeedbackError(null);
                  setSaveSuccess(null);
                  setEditing(true);
                }}
                className="flex-1 py-2.5 rounded-full bg-[#8B2FA8] hover:bg-[#9B1FE8] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit Profile</span>
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-5 py-2.5 rounded-full bg-slate-100 dark:bg-[#242129] hover:bg-slate-200 dark:hover:bg-[#2F2B36] text-slate-800 dark:text-white text-sm font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const ProfileAppCacheRow: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean>(isAppCacheEnabled);
  const [activityCount, setActivityCount] = useState<number>(
    () => loadBackgroundAppState().activityCount
  );

  const toggleCache = () => {
    const next = !enabled;
    setAppCacheEnabled(next);
    setEnabled(next);
    setActivityCount(loadBackgroundAppState().activityCount);
  };

  const clearCache = () => {
    clearBackgroundAppState();
    setActivityCount(0);
  };

  return (
    <div className="rounded-2xl bg-slate-50/90 dark:bg-[#0E0E14] border border-slate-200/80 dark:border-white/10 px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-bold text-slate-900 dark:text-white">
          App Cache
        </p>
        <p className="text-[11px] text-slate-500 dark:text-white/50 truncate">
          {enabled ? `${activityCount} user activity entries saved` : 'Paused'}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={clearCache}
          className="px-2.5 py-1 rounded-full bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-[11px] font-semibold text-slate-800 dark:text-white/85"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={toggleCache}
          className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
            enabled
              ? 'bg-[#9B1FE8] text-white'
              : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-white/70'
          }`}
        >
          {enabled ? 'On' : 'Off'}
        </button>
      </div>
    </div>
  );
};

