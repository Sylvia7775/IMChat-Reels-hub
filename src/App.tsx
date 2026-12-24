import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Compass,
  Flame,
  Home,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Play,
  Plus,
  Radio,
  Search,
  Send,
  ShieldAlert,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { CommentsPanel } from './components/CommentsPanel';
import { CreateStudio, NewVideoDraft } from './components/CreateStudio';
import { GetStartedModal, ImchatSessionUser } from './components/GetStartedModal';
import { MediaThumb } from './components/MediaThumb';
import { MessageRecipient, MessagesPage } from './components/MessagesPage';
import { ProfileSavePayload, ProfileView } from './components/ProfileView';
import { ReelPlayer } from './components/ReelPlayer';
import { WeedchatBridge, WeedchatConfig } from './components/WeedchatBridge';
import {
  CommentItem,
  CreatorItem,
  INITIAL_COMMENTS,
  SHOWCASE_CREATORS,
  SHOWCASE_VIDEOS,
  VideoItem,
  formatCompactCount,
} from './data/showcase';
import { apiUrl, parseJsonResponse } from './lib/api';
import {
  loadBackgroundAppState,
  recordBackgroundActivity,
  saveBackgroundAppState,
} from './lib/appCache';
import {
  AppearanceColorId,
  applyAppearanceColor,
  loadSavedAppearanceColor,
} from './lib/appearance';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isFirestoreQuotaError,
} from './lib/firebase';
import { parseExternalMediaUrl } from './lib/externalMedia';
import {
  DEFAULT_IMCHAT_URL,
  isTrustedImchatOrigin,
  sanitizeMediaUrl,
} from './lib/imchat';
import { executeRecaptcha } from './lib/recaptcha';
import {
  clearCachedUserProfile,
  getAuthenticatedUser,
  isAdminUser,
  normalizeUsernamePair,
  updateUserProfileWithHandle,
  uploadProfileAvatarImage,
  uploadReel,
} from './lib/userService';

type AppTab =
  | 'home'
  | 'trending'
  | 'following'
  | 'create'
  | 'search'
  | 'profile'
  | 'admin'
  | 'messages';
type FeedFilter = 'trending' | 'live' | 'following';
type DrawerTab = 'weedchat' | 'comments';

const DEFAULT_WEEDCHAT_CONFIG: WeedchatConfig = {
  weedchatAppUrl: DEFAULT_IMCHAT_URL,
  weedchatChannel: '#general',
  weedchatHandle: '',
  autoShareToWeedchat: false,
};

const RESERVED_GUEST_NAMES = new Set([
  'guest',
  '@guest',
  'guest creator',
  '@guest_creator',
  'imchat reels guest',
  'anonymous',
]);

function sanitizeGuestName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (cleaned.length < 2 || cleaned.startsWith('@') || RESERVED_GUEST_NAMES.has(cleaned.toLowerCase())) {
    return '';
  }
  return cleaned;
}

interface LocalUserMeta {
  displayName: string;
  handle: string;
  email: string;
  location: string;
  zipCode: string;
  bio: string;
}

function loadLocalUserMeta(): LocalUserMeta {
  try {
    const raw = localStorage.getItem('imchat_user_profile_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalUserMeta>;
      return {
        displayName: String(parsed.displayName || '').slice(0, 60),
        handle: String(parsed.handle || '').slice(0, 40),
        email: String(parsed.email || '').slice(0, 200),
        location: String(parsed.location || '').slice(0, 80),
        zipCode: String(parsed.zipCode || '').slice(0, 20),
        bio: String(parsed.bio || '').slice(0, 240),
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    displayName: '',
    handle: '',
    email: '',
    location: '',
    zipCode: '',
    bio: '',
  };
}

function saveLocalUserMeta(next: LocalUserMeta): void {
  try {
    localStorage.setItem('imchat_user_profile_v1', JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function loadLocalGuestName(): string {
  const meta = loadLocalUserMeta();
  if (meta.displayName.trim()) return meta.displayName.trim();
  try {
    return sanitizeGuestName(localStorage.getItem('imchat_reels_guest_name') || '');
  } catch {
    return '';
  }
}

function loadLocalGuestBio(): string {
  const meta = loadLocalUserMeta();
  if (meta.bio.trim()) return meta.bio.trim();
  try {
    return (localStorage.getItem('imchat_reels_guest_bio') || '').slice(0, 240);
  } catch {
    return '';
  }
}

function loadLocalCustomAvatars(): Record<string, string> {
  try {
    const raw = localStorage.getItem('imchat_custom_avatars_v1');
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [uid, val] of Object.entries(parsed)) {
      if (typeof val === 'string') {
        const safe = sanitizeMediaUrl(val);
        if (safe) clean[uid] = safe;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

const LOCAL_REELS_KEY = 'imchat_local_reels_v1';

function loadLocalFallbackReels(): VideoItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_REELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VideoItem =>
        Boolean(item && typeof item === 'object' && typeof (item as VideoItem).id === 'string')
    );
  } catch {
    return [];
  }
}

function saveLocalFallbackReels(items: VideoItem[]): void {
  try {
    const persistable = items
      .filter((item) => !item.mediaUrl.startsWith('blob:'))
      .slice(0, 30);
    localStorage.setItem(LOCAL_REELS_KEY, JSON.stringify(persistable));
  } catch {
    // Ignore localStorage quota failures cleanly
  }
}

function loadLocalCustomCovers(): Record<string, string> {
  try {
    const raw = localStorage.getItem('imchat_custom_covers_v1');
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [uid, val] of Object.entries(parsed)) {
      if (typeof val === 'string') {
        const safe = sanitizeMediaUrl(val);
        if (safe) clean[uid] = safe;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

const LOCAL_CREATORS_KEY = 'imchat_public_creators_v1';

function loadLocalPublicCreators(): CreatorItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CREATORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CreatorItem =>
        Boolean(item && typeof item === 'object' && typeof (item as CreatorItem).uid === 'string')
    );
  } catch {
    return [];
  }
}

function saveLocalPublicCreators(items: CreatorItem[]): void {
  try {
    localStorage.setItem(LOCAL_CREATORS_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore localStorage quota failures cleanly
  }
}

function loadLocalWeedchatConfig(): WeedchatConfig {
  try {
    const raw = localStorage.getItem('velvetreel_weedchat_config');
    if (raw) {
      return { ...DEFAULT_WEEDCHAT_CONFIG, ...(JSON.parse(raw) as Partial<WeedchatConfig>) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WEEDCHAT_CONFIG;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [imchatSession, setImchatSession] = useState<{
    token: string;
    user: ImchatSessionUser;
  } | null>(null);
  const [localUserMeta, setLocalUserMeta] = useState<LocalUserMeta>(loadLocalUserMeta);
  const [guestName, setGuestName] = useState<string>(loadLocalGuestName);
  const [guestBio, setGuestBio] = useState<string>(loadLocalGuestBio);
  const [guestDismissed, setGuestDismissed] = useState<boolean>(() => Boolean(loadLocalGuestName()));
  const initialBgState = useMemo(() => loadBackgroundAppState(), []);
  const [entryGateDismissed, setEntryGateDismissed] = useState<boolean>(true);
  const [forceGuestPrompt, setForceGuestPrompt] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'signup'>('login');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [adminInitialSubTab, setAdminInitialSubTab] = useState<
    'videos' | 'upload-video' | 'profiles' | 'stickers' | 'appearance' | 'malware'
  >('videos');
  const [previousTab, setPreviousTab] = useState<Exclude<AppTab, 'messages'>>('home');
  const [messageRecipient, setMessageRecipient] = useState<MessageRecipient | null>(null);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>(initialBgState.lastFeedFilter);
  const [activeVideoIndex, setActiveVideoIndex] = useState(0);
  const [viewedCreatorId, setViewedCreatorId] = useState<string | null>(null);

  const [userVideos, setUserVideos] = useState<VideoItem[]>(loadLocalFallbackReels);
  const [imchatSyncedVideos, setImchatSyncedVideos] = useState<VideoItem[]>([]);
  const [imchatAvatarByUid, setImchatAvatarByUid] = useState<Record<string, string>>({});
  const [customAvatarsByUid, setCustomAvatarsByUid] =
    useState<Record<string, string>>(loadLocalCustomAvatars);
  const customAvatarsRef = useRef<Record<string, string>>(customAvatarsByUid);
  const [customCoversByUid, setCustomCoversByUid] =
    useState<Record<string, string>>(loadLocalCustomCovers);
  const customCoversRef = useRef<Record<string, string>>(customCoversByUid);
  const [userCreators, setUserCreators] = useState<CreatorItem[]>(loadLocalPublicCreators);
  const [myProfile, setMyProfile] = useState<CreatorItem | null>(null);
  const [followedIds, setFollowedIds] = useState<Set<string>>(
    () =>
      new Set([
        'creator_jenny_wilson',
        'creator_lisa_blackp',
        'creator_milan',
        ...initialBgState.followedIds,
      ])
  );
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set(initialBgState.likedIds));
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set(initialBgState.savedIds));
  const [commentsByVideo, setCommentsByVideo] =
    useState<Record<string, CommentItem[]>>(INITIAL_COMMENTS);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState('All');

  const [weedchatConfig, setWeedchatConfig] = useState<WeedchatConfig>(loadLocalWeedchatConfig);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('weedchat');
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [pendingShareVideo, setPendingShareVideo] = useState<VideoItem | null>(null);
  const [commentText, setCommentText] = useState('');
  const [commentAlsoWeedchat, setCommentAlsoWeedchat] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('imchat_reels_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [appearanceColor, setAppearanceColor] =
    useState<AppearanceColorId>(loadSavedAppearanceColor);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
    document.documentElement.style.backgroundColor = theme === 'dark' ? '#09090D' : '#FFFFFF';
    document.body.style.backgroundColor = theme === 'dark' ? '#09090D' : '#FFFFFF';
    try {
      localStorage.setItem('imchat_reels_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    applyAppearanceColor(appearanceColor);
  }, [appearanceColor]);

  // Keep viewport height synced smoothly across window resizes, rotation, and mobile keyboards
  useEffect(() => {
    let rafId = 0;
    const updateViewportHeight = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const nextHeight = window.visualViewport?.height || window.innerHeight;
        document.documentElement.style.setProperty('--app-vh', `${Math.round(nextHeight)}px`);
      });
    };
    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight, { passive: true });
    window.addEventListener('orientationchange', updateViewportHeight, { passive: true });
    window.visualViewport?.addEventListener('resize', updateViewportHeight, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateViewportHeight);
      window.removeEventListener('orientationchange', updateViewportHeight);
      window.visualViewport?.removeEventListener('resize', updateViewportHeight);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const openMessagesPage = useCallback(
    (recipient?: MessageRecipient) => {
      if (activeTab !== 'messages') {
        setPreviousTab(activeTab);
      }
      if (recipient) {
        setMessageRecipient(recipient);
      }
      setEntryGateDismissed(true);
      setShowAuthModal(false);
      setMobileSheetOpen(false);
      setActiveTab('messages');
    },
    [activeTab]
  );

  const touchStartYRef = useRef<number | null>(null);
  const wheelLockRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    customAvatarsRef.current = customAvatarsByUid;
  }, [customAvatarsByUid]);

  useEffect(() => {
    customCoversRef.current = customCoversByUid;
  }, [customCoversByUid]);

  // Silently restore email/password session cookie so signed-in users stay signed in across visits
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/imchat/session'), { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: ImchatSessionUser } | null) => {
        if (cancelled || !data?.user) return;
        const restored = data.user;
        setImchatSession((prev) => prev || { token: '', user: restored });
        const customAv = customAvatarsRef.current[restored.uid];
        const nextAvatar =
          customAv ||
          sanitizeMediaUrl(restored.profileImage) ||
          '/src/assets/images/creator_jenny_festival_1797511360912.jpg';
        setMyProfile((prev) =>
          prev || {
            uid: restored.uid,
            handle: restored.username,
            displayName: restored.displayName,
            bio: restored.bio,
            avatarUrl: nextAvatar,
            coverUrl: nextAvatar,
            category: restored.category || 'Creator',
            followersCount: 0,
            followingCount: 0,
            likesCount: 0,
          }
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Silent background persistence for preferences & interactions
  useEffect(() => {
    saveBackgroundAppState({
      lastFeedFilter: feedFilter,
      likedIds: Array.from(likedIds),
      savedIds: Array.from(savedIds),
      followedIds: Array.from(followedIds),
    });
  }, [feedFilter, likedIds, savedIds, followedIds]);

  useEffect(() => {
    if (!user && !imchatSession) return;
    const uid = user?.uid || imchatSession?.user.uid || null;
    const name = myProfile?.displayName || user?.displayName || imchatSession?.user.displayName || null;
    const handle = myProfile?.handle || imchatSession?.user.username || null;
    saveBackgroundAppState({
      lastSignedInUid: uid,
      lastSignedInName: name,
      lastSignedInHandle: handle,
    });
  }, [user, imchatSession, myProfile?.displayName, myProfile?.handle]);

  useEffect(() => {
    recordBackgroundActivity('tab', activeTab);
  }, [activeTab]);

  // Keep entryGateDismissed referenced cleanly for modal callbacks
  void entryGateDismissed;

  const syncProfileMediaFromImchat = useCallback(
    async (
      targetUid: string,
      targetHandle: string,
      targetName: string,
      fallbackAvatar: string,
      options?: { forceOverwriteAvatar?: boolean }
    ) => {
      if (!targetUid && !targetHandle) return;
      try {
        const res = await fetch(
          apiUrl(
            `/api/imchat/profile-media?uid=${encodeURIComponent(targetUid)}&handle=${encodeURIComponent(targetHandle)}`
          )
        );
        if (!res.ok) return;
        const data = await parseJsonResponse<{
          profileImage?: string;
          displayName?: string;
          username?: string;
          videos?: Array<{
            id: string;
            title: string;
            caption: string;
            videoUrl: string;
            thumbnailUrl: string;
            mediaType: 'video' | 'photo';
            durationLabel: string;
            soundTitle: string;
          }>;
        }>(res);

        const customAvatar = customAvatarsRef.current[targetUid];
        const resolvedAvatar = sanitizeMediaUrl(data.profileImage);
        if (resolvedAvatar && (options?.forceOverwriteAvatar || !customAvatar)) {
          setImchatAvatarByUid((prev) => ({ ...prev, [targetUid]: resolvedAvatar }));
          setMyProfile((prev) =>
            prev && prev.uid === targetUid
              ? { ...prev, avatarUrl: resolvedAvatar, coverUrl: resolvedAvatar }
              : prev
          );
        }

        if (Array.isArray(data.videos) && data.videos.length > 0) {
          const mapped: VideoItem[] = data.videos.map((v) => ({
            id: v.id,
            authorId: targetUid,
            authorHandle: data.username || targetHandle || '@creator',
            authorName: data.displayName || targetName || 'Creator',
            authorAvatar: customAvatar || resolvedAvatar || fallbackAvatar,
            title: v.title,
            caption: v.caption,
            mediaUrl: v.videoUrl,
            thumbnailUrl: v.thumbnailUrl || v.videoUrl,
            visibility: 'public',
            mediaType: v.mediaType || 'video',
            postMode: 'post',
            soundTitle: v.soundTitle || 'imchat Audio',
            durationLabel: v.durationLabel || '0:15',
            effectName: 'Natural',
            isPublic: true,
            likesCount: 0,
            commentsCount: 0,
            sharesCount: 0,
            category: 'Community',
            isShowcase: false,
          }));
          setImchatSyncedVideos((prev) => {
            const byId = new Map(prev.map((item) => [item.id, item]));
            mapped.forEach((item) => byId.set(item.id, item));
            return Array.from(byId.values());
          });
        }
      } catch {
        // ignore transient network errors
      }
    },
    []
  );

  // Listen to trusted postMessage events & query parameters from partner imchat apps
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramAvatar = sanitizeMediaUrl(params.get('avatar') || params.get('profileImage'));
    const paramUid = params.get('uid')?.trim() || '';
    const paramHandle = params.get('handle')?.trim() || params.get('username')?.trim() || '';
    const paramVideoUrl = sanitizeMediaUrl(params.get('video_url') || params.get('videoUrl'));

    if (paramAvatar && paramUid) {
      setImchatAvatarByUid((prev) => ({ ...prev, [paramUid]: paramAvatar }));
    }
    if (paramUid || paramHandle) {
      void syncProfileMediaFromImchat(
        paramUid || paramHandle,
        paramHandle,
        params.get('name') || 'imchat Creator',
        paramAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg'
      );
    }
    if (paramVideoUrl) {
      void fetch(apiUrl('/api/reels/import-url'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: paramVideoUrl,
          title: params.get('title') || 'imchat Video',
        }),
      })
        .then((r) => (r.ok ? parseJsonResponse<{ url?: string; mediaType?: 'video' | 'photo' }>(r) : null))
        .then((data: { url?: string; mediaType?: 'video' | 'photo' } | null) => {
          if (!data?.url) return;
          const targetAuthorId = paramUid || user?.uid || imchatSession?.user.uid || 'imchat_partner';
          const importedItem: VideoItem = {
            id: `imchat_url_${Date.now()}`,
            authorId: targetAuthorId,
            authorHandle: paramHandle || '@imchat_creator',
            authorName: params.get('name') || 'imchat Creator',
            authorAvatar:
              paramAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
            title: (params.get('title') || 'Shared from imchat').slice(0, 160),
            caption: '',
            mediaUrl: data.url,
            thumbnailUrl: data.url,
            visibility: 'public',
            mediaType: data.mediaType || 'video',
            postMode: 'post',
            soundTitle: 'imchat Audio',
            durationLabel: '0:15',
            effectName: 'Natural',
            isPublic: true,
            likesCount: 0,
            commentsCount: 0,
            sharesCount: 0,
            category: 'Community',
            isShowcase: false,
          };
          setImchatSyncedVideos((prev) => [importedItem, ...prev]);
        })
        .catch(() => {});
    }

    const onPartnerMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin && !isTrustedImchatOrigin(event.origin)) {
        return;
      }
      const msg = (event.data || {}) as Record<string, unknown>;
      if (msg.type === 'imchat:sync-profile') {
        const uid = String(msg.uid || user?.uid || imchatSession?.user.uid || '');
        const handle = String(msg.username || msg.handle || '@imchat_creator');
        const name = String(msg.displayName || 'Creator');
        const avatar = sanitizeMediaUrl(msg.profileImage || msg.avatarUrl);
        if (avatar && uid && !customAvatarsRef.current[uid]) {
          setImchatAvatarByUid((prev) => ({ ...prev, [uid]: avatar }));
        }
        if (user) {
          void user
            .getIdToken()
            .then((idToken) =>
              fetch(apiUrl('/api/imchat/sync-media'), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  uid,
                  username: handle,
                  displayName: name,
                  profileImage: avatar,
                  videos: Array.isArray(msg.videos) ? msg.videos : [],
                }),
              })
            )
            .catch(() => {})
            .then(() => syncProfileMediaFromImchat(uid, handle, name, avatar));
        } else {
          void syncProfileMediaFromImchat(uid, handle, name, avatar);
        }
      } else if (msg.type === 'imchat:upload-reel' && typeof msg.videoUrl === 'string') {
        const safeVideo = sanitizeMediaUrl(msg.videoUrl);
        if (!safeVideo) return;
        const importedItem: VideoItem = {
          id: `imchat_msg_${Date.now()}`,
          authorId: String(msg.userId || user?.uid || imchatSession?.user.uid || 'imchat_partner'),
          authorHandle: String(msg.username || '@imchat_creator'),
          authorName: String(msg.authorName || 'imchat Creator'),
          authorAvatar:
            sanitizeMediaUrl(msg.authorAvatar) ||
            '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
          title: String(msg.title || 'Uploaded from imchat').slice(0, 160),
          caption: String(msg.caption || '').slice(0, 300),
          mediaUrl: safeVideo,
          thumbnailUrl: sanitizeMediaUrl(msg.thumbnailUrl) || safeVideo,
          visibility: 'public',
          mediaType: 'video',
          postMode: 'post',
          soundTitle: 'imchat Audio',
          durationLabel: '0:15',
          effectName: 'Natural',
          isPublic: true,
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          category: 'Community',
          isShowcase: false,
        };
        setImchatSyncedVideos((prev) => [importedItem, ...prev]);
        showToast(`Received reel "${importedItem.title}" from imchat`);
      }
    };

    window.addEventListener('message', onPartnerMessage);
    return () => window.removeEventListener('message', onPartnerMessage);
  }, [imchatSession?.user.uid, showToast, syncProfileMediaFromImchat, user?.uid]);

  const hydratedUidRef = useRef<string | null>(null);
  const loadedCommentReelsRef = useRef<Set<string>>(new Set());
  const quotaHitRef = useRef<boolean>(false);

  // Real-time public creator directory & public reels (visible logged-out and logged-in, cached across reloads)
  useEffect(() => {
    if (!authReady || quotaHitRef.current) {
      return;
    }

    const creatorsQuery = query(
      collection(db, 'users'),
      where('isPublic', '==', true),
      limit(50)
    );
    const reelsQuery = query(
      collection(db, 'reels'),
      where('visibility', '==', 'public'),
      limit(50)
    );

    const unsubCreators = onSnapshot(
      creatorsQuery,
      (snap) => {
        const loadedCreators: CreatorItem[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const av =
            sanitizeMediaUrl((data.profileImage || data.avatarUrl) as string | undefined) ||
            '/src/assets/images/creator_milan_street_1797511360093.jpg';
          return {
            uid: String(data.uid || d.id),
            handle: String(data.username || '@creator'),
            displayName: String(data.displayName || 'Creator'),
            category: String(data.category || 'Personal User'),
            bio: String(data.bio || ''),
            avatarUrl: av,
            coverUrl: av,
            followersCount: Number(data.followersCount || 0),
            followingCount: Number(data.followingCount || 0),
            likesCount: Number(data.likesCount || 0),
          };
        });
        if (loadedCreators.length > 0) {
          setUserCreators((prev) => {
            const map = new Map<string, CreatorItem>();
            prev.forEach((c) => map.set(c.uid, c));
            loadedCreators.forEach((c) => map.set(c.uid, c));
            const merged = Array.from(map.values());
            saveLocalPublicCreators(merged);
            return merged;
          });
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHitRef.current = true;
        }
      }
    );

    const unsubReels = onSnapshot(
      reelsQuery,
      (snap) => {
        const reelMap = new Map<string, { item: VideoItem; createdAtMs: number }>();
        snap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          const vis = (data.visibility as 'public' | 'followers' | 'private') || 'public';
          const ts = data.createdAt as { toMillis?: () => number } | undefined;
          const createdAtMs = typeof ts?.toMillis === 'function' ? ts.toMillis() : 0;
          const videoUrl = String(data.videoUrl || '');
          reelMap.set(d.id, {
            item: {
              id: d.id,
              authorId: String(data.userId || ''),
              authorHandle: String(data.username || '@creator'),
              authorName: String(data.authorName || 'Creator'),
              authorAvatar: String(
                data.authorAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg'
              ),
              title: String(data.title || 'Untitled Reel'),
              caption: String(data.caption || ''),
              mediaUrl: videoUrl,
              thumbnailUrl: String(data.thumbnailUrl || videoUrl),
              visibility: vis,
              mediaType: (data.mediaType as 'video' | 'photo' | 'text') || 'photo',
              postMode: (data.postMode as 'post' | 'story' | 'template') || 'post',
              soundTitle: String(data.soundTitle || 'Original Sound'),
              durationLabel: String(data.durationLabel || '0:15'),
              effectName: String(data.effectName || 'Natural'),
              isPublic: vis === 'public',
              likesCount: Number(data.likesCount || 0),
              commentsCount: Number(data.commentsCount || 0),
              sharesCount: Number(data.sharesCount || 0),
              category: 'Community',
              isShowcase: false,
            },
            createdAtMs,
          });
        });

        if (reelMap.size > 0) {
          const sortedVideos = Array.from(reelMap.values())
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
            .map((entry) => entry.item);
          setUserVideos((prev) => {
            const mergedMap = new Map<string, VideoItem>();
            sortedVideos.forEach((v) => mergedMap.set(v.id, v));
            prev.forEach((v) => {
              if (!mergedMap.has(v.id)) mergedMap.set(v.id, v);
            });
            const merged = Array.from(mergedMap.values());
            saveLocalFallbackReels(merged);
            return merged;
          });
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHitRef.current = true;
        }
      }
    );

    return () => {
      unsubCreators();
      unsubReels();
    };
  }, [authReady]);

  // Load Firestore data when authReady && user is authenticated (once per UID per session)
  useEffect(() => {
    if (!authReady || !user) {
      hydratedUidRef.current = null;
      if (!imchatSession) {
        setMyProfile(null);
      }
      return;
    }

    const uid = user.uid;
    if (hydratedUidRef.current === uid || quotaHitRef.current) {
      return;
    }
    hydratedUidRef.current = uid;

    const hydrateUserWorkspace = async () => {
      // 1. Ensure user's public profile exists via getAuthenticatedUser() + atomic usernames/{usernameLower}
      const profilePath = `users/${uid}`;
      const googlePhoto = sanitizeMediaUrl(user.photoURL);
      let resolvedUsername = '@creator';
      let resolvedDisplayName = user.displayName || 'Creator';
      let resolvedAvatar =
        googlePhoto || '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

      let quotaNoticeShown = false;
      const notifyQuotaOnce = () => {
        quotaHitRef.current = true;
        if (!quotaNoticeShown) {
          quotaNoticeShown = true;
          showToast('Showing cached data while database quota resets.');
        }
      };

      try {
        const profile = await getAuthenticatedUser();
        const customAv = customAvatarsRef.current[uid];
        resolvedUsername = profile.username;
        resolvedDisplayName = profile.displayName;
        resolvedAvatar = customAv || profile.profileImage;
        setMyProfile({
          uid: profile.uid,
          handle: profile.username,
          displayName: profile.displayName,
          bio: profile.bio,
          avatarUrl: resolvedAvatar,
          coverUrl: resolvedAvatar,
          category: profile.category,
          followersCount: profile.followersCount,
          followingCount: profile.followingCount,
          likesCount: profile.likesCount,
        });
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyQuotaOnce();
          return; // Stop issuing remaining Firestore queries once quota is hit
        } else if (user) {
          console.warn('Profile load deferred:', err);
        }
      }

      void syncProfileMediaFromImchat(uid, resolvedUsername, resolvedDisplayName, resolvedAvatar);

      // 2. Load private WeedChat / imchat settings
      const settingsPath = `users/${uid}/private/settings`;
      try {
        const settingsSnap = await getDoc(doc(db, 'users', uid, 'private', 'settings'));
        if (settingsSnap.exists()) {
          const d = settingsSnap.data() as Record<string, unknown>;
          const loaded: WeedchatConfig = {
            weedchatAppUrl: String(d.weedchatAppUrl || DEFAULT_IMCHAT_URL),
            weedchatChannel: String(d.weedchatChannel || '#general'),
            weedchatHandle: String(d.weedchatHandle || '@creator'),
            autoShareToWeedchat: Boolean(d.autoShareToWeedchat),
          };
          setWeedchatConfig(loaded);
          localStorage.setItem('velvetreel_weedchat_config', JSON.stringify(loaded));
        }
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyQuotaOnce();
          return;
        } else {
          console.warn('Settings load deferred:', settingsPath, err);
        }
      }

      // 3. Load public creator profiles from users (bounded list query enforcing isPublic == true)
      try {
        const creatorsQ = query(
          collection(db, 'users'),
          where('isPublic', '==', true),
          limit(20)
        );
        const creatorSnaps = await getDocs(creatorsQ);
        const loadedCreators: CreatorItem[] = creatorSnaps.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const av =
            sanitizeMediaUrl((data.profileImage || data.avatarUrl) as string | undefined) ||
            '/src/assets/images/creator_milan_street_1797511360093.jpg';
          return {
            uid: String(data.uid || d.id),
            handle: String(data.username || '@creator'),
            displayName: String(data.displayName || 'Creator'),
            category: String(data.category || 'Creator'),
            bio: String(data.bio || ''),
            avatarUrl: av,
            coverUrl: av,
            followersCount: Number(data.followersCount || 0),
            followingCount: Number(data.followingCount || 0),
            likesCount: Number(data.likesCount || 0),
          };
        });
        setUserCreators(loadedCreators);
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyQuotaOnce();
          return;
        } else {
          console.warn('Creators list deferred:', err);
        }
      }

      // 4. Load reels (single deduplicated query for admin, bounded public + own queries for users)
      try {
        const reelQueries = isAdminUser(user.email, user.emailVerified)
          ? [getDocs(query(collection(db, 'reels'), limit(40)))]
          : [
              getDocs(query(collection(db, 'reels'), where('visibility', '==', 'public'), limit(20))),
              getDocs(query(collection(db, 'reels'), where('userId', '==', uid), limit(20))),
            ];
        const reelResults = await Promise.all(reelQueries);

        const reelMap = new Map<string, { item: VideoItem; createdAtMs: number }>();
        const ingestSnapshot = (d: { id: string; data: () => Record<string, unknown> }) => {
          const data = d.data();
          const vis = (data.visibility as 'public' | 'followers' | 'private') || 'public';
          const ts = data.createdAt as { toMillis?: () => number } | undefined;
          const createdAtMs = typeof ts?.toMillis === 'function' ? ts.toMillis() : 0;
          const videoUrl = String(data.videoUrl || '');
          const item: VideoItem = {
            id: d.id,
            authorId: String(data.userId || ''),
            authorHandle: String(data.username || '@creator'),
            authorName: String(data.authorName || 'Creator'),
            authorAvatar: String(
              data.authorAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg'
            ),
            title: String(data.title || 'Untitled Reel'),
            caption: String(data.caption || ''),
            mediaUrl: videoUrl,
            thumbnailUrl: String(data.thumbnailUrl || videoUrl),
            visibility: vis,
            mediaType: (data.mediaType as 'video' | 'photo' | 'text') || 'photo',
            postMode: (data.postMode as 'post' | 'story' | 'template') || 'post',
            soundTitle: String(data.soundTitle || 'Original Sound'),
            durationLabel: String(data.durationLabel || '0:15'),
            effectName: String(data.effectName || 'Natural'),
            isPublic: vis === 'public',
            likesCount: Number(data.likesCount || 0),
            commentsCount: Number(data.commentsCount || 0),
            sharesCount: Number(data.sharesCount || 0),
            category: 'Community',
            isShowcase: false,
          };
          reelMap.set(d.id, { item, createdAtMs });
        };

        reelResults.forEach((snap) => snap.docs.forEach(ingestSnapshot));

        const sortedVideos = Array.from(reelMap.values())
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
          .map((entry) => entry.item);
        const localSaved = loadLocalFallbackReels().filter(
          (localItem) => !reelMap.has(localItem.id)
        );
        setUserVideos([...localSaved, ...sortedVideos]);
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyQuotaOnce();
          setUserVideos(loadLocalFallbackReels());
          return;
        } else {
          console.warn('Reels list deferred:', err);
        }
      }

      // 5. Load user follows, reel likes, saved reels
      try {
        const [followSnaps, likeSnaps, saveSnaps] = await Promise.all([
          getDocs(query(collection(db, 'follows'), where('followerId', '==', uid), limit(50))),
          getDocs(query(collection(db, 'reel_likes'), where('userId', '==', uid), limit(50))),
          getDocs(query(collection(db, 'saved_reels'), where('userId', '==', uid), limit(50))),
        ]);

        const fSet = new Set<string>(['creator_jenny_wilson', 'creator_lisa_blackp']);
        followSnaps.forEach((s) => {
          const tId = String(s.data().targetId || '');
          if (tId) fSet.add(tId);
        });
        setFollowedIds(fSet);

        const lSet = new Set<string>();
        likeSnaps.forEach((s) => {
          const rId = String(s.data().reelId || '');
          if (rId) lSet.add(rId);
        });
        setLikedIds(lSet);

        const sSet = new Set<string>();
        saveSnaps.forEach((s) => {
          const rId = String(s.data().reelId || '');
          if (rId) sSet.add(rId);
        });
        setSavedIds(sSet);
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          notifyQuotaOnce();
        } else {
          console.warn('Follows list deferred:', err);
        }
      }
    };

    void hydrateUserWorkspace();
  }, [authReady, user]);

  // Combined datasets (deduplicate synced imchat videos & Firestore reels + apply custom camera avatars)
  const allVideos = useMemo(() => {
    const map = new Map<string, VideoItem>();
    [...userVideos, ...imchatSyncedVideos, ...SHOWCASE_VIDEOS].forEach((v) => {
      if (!map.has(v.id)) {
        const av = customAvatarsByUid[v.authorId] || imchatAvatarByUid[v.authorId];
        map.set(v.id, av ? { ...v, authorAvatar: av } : v);
      }
    });
    return Array.from(map.values());
  }, [userVideos, imchatSyncedVideos, customAvatarsByUid, imchatAvatarByUid]);

  const allCreators = useMemo(() => {
    const map = new Map<string, CreatorItem>();
    SHOWCASE_CREATORS.forEach((c) => {
      const av = customAvatarsByUid[c.uid] || imchatAvatarByUid[c.uid];
      const cov = customCoversByUid[c.uid];
      map.set(c.uid, {
        ...c,
        ...(av ? { avatarUrl: av } : {}),
        ...(cov ? { coverUrl: cov } : av ? { coverUrl: av } : {}),
      });
    });
    userCreators.forEach((c) => {
      const av = customAvatarsByUid[c.uid] || imchatAvatarByUid[c.uid];
      const cov = customCoversByUid[c.uid];
      map.set(c.uid, {
        ...c,
        ...(av ? { avatarUrl: av } : {}),
        ...(cov ? { coverUrl: cov } : av ? { coverUrl: av } : {}),
      });
    });
    if (myProfile) {
      const av = customAvatarsByUid[myProfile.uid] || imchatAvatarByUid[myProfile.uid];
      const cov = customCoversByUid[myProfile.uid];
      map.set(myProfile.uid, {
        ...myProfile,
        ...(av ? { avatarUrl: av } : {}),
        ...(cov ? { coverUrl: cov } : av ? { coverUrl: av } : {}),
      });
    }
    return Array.from(map.values());
  }, [userCreators, myProfile, imchatAvatarByUid, customAvatarsByUid, customCoversByUid]);

  const feedVideos = useMemo(() => {
    const visibleFeed = allVideos.filter(
      (v) => v.isPublic || (user && v.authorId === user.uid)
    );
    if (feedFilter === 'live') {
      return visibleFeed.filter((v) => v.isLive);
    }
    if (feedFilter === 'following') {
      const filtered = visibleFeed.filter((v) => followedIds.has(v.authorId));
      return filtered.length > 0 ? filtered : visibleFeed;
    }
    return visibleFeed;
  }, [allVideos, feedFilter, followedIds, user]);

  const clampedIndex = Math.min(activeVideoIndex, Math.max(0, feedVideos.length - 1));
  const activeVideo = feedVideos[clampedIndex] || allVideos[0] || null;

  // Load Firestore comments for non-showcase active reel (cached per reel ID, primitive deps)
  const activeVideoId = activeVideo?.id || '';
  const activeVideoIsShowcase = Boolean(activeVideo?.isShowcase);
  const currentUserUid = user?.uid || '';

  useEffect(() => {
    if (!authReady || !currentUserUid || !activeVideoId || activeVideoIsShowcase || quotaHitRef.current) {
      return;
    }
    if (loadedCommentReelsRef.current.has(activeVideoId)) {
      return;
    }
    loadedCommentReelsRef.current.add(activeVideoId);

    const loadComments = async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'reels', activeVideoId, 'comments'), orderBy('createdAt', 'desc'), limit(25))
        );
        const list: CommentItem[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            videoId: activeVideoId,
            authorId: String(data.userId || ''),
            authorName: String(data.authorName || 'Creator'),
            authorHandle: String(data.username || '@creator'),
            text: String(data.text || ''),
            sharedToWeedchat: Boolean(data.sharedToWeedchat),
            createdAtLabel: 'Just now',
          };
        });
        setCommentsByVideo((prev) => ({ ...prev, [activeVideoId]: list }));
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          quotaHitRef.current = true;
          return;
        }
        loadedCommentReelsRef.current.delete(activeVideoId);
        console.warn('Comments load deferred:', `reels/${activeVideoId}/comments`, err);
      }
    };
    void loadComments();
  }, [authReady, currentUserUid, activeVideoId, activeVideoIsShowcase]);

  // Keyboard navigation on Home Feed
  useEffect(() => {
    if (activeTab !== 'home') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveVideoIndex((i) => Math.min(feedVideos.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveVideoIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, feedVideos.length]);

  const handleSignInWithGoogle = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await executeRecaptcha('google_login');
      await signInWithPopup(auth, googleProvider);
      setForceGuestPrompt(false);
      setGuestDismissed(true);
      setEntryGateDismissed(true);
      setShowAuthModal(false);
      // After user logs in from imchat reels, redirect directly to her reel profile page
      setViewedCreatorId(null);
      setActiveTab('profile');
      showToast('Signed in with Google');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
        const host = window.location.hostname || 'im-chat-reels-hub.vercel.app';
        setAuthError(
          `This domain (${host}) is not authorized in Firebase yet. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setAuthError(rawMsg);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleImchatAuthSuccess = (payload: {
    token: string;
    user: ImchatSessionUser;
    redirectTarget: 'reel_profile' | 'imchat_profile';
    imchatProfileUrl: string;
  }) => {
    const customAv = customAvatarsRef.current[payload.user.uid];
    const nextAvatar =
      customAv ||
      sanitizeMediaUrl(payload.user.profileImage) ||
      '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

    setImchatSession({ token: payload.token, user: payload.user });
    setForceGuestPrompt(false);
    setGuestDismissed(true);
    setMyProfile({
      uid: payload.user.uid,
      handle: payload.user.username,
      displayName: payload.user.displayName,
      bio: payload.user.bio,
      avatarUrl: nextAvatar,
      coverUrl: nextAvatar,
      category: payload.user.category || 'Creator',
      followersCount: 0,
      followingCount: followedIds.size,
      likesCount: likedIds.size,
    });
    setImchatAvatarByUid((prev) => ({ ...prev, [payload.user.uid]: nextAvatar }));
    void syncProfileMediaFromImchat(
      payload.user.uid,
      payload.user.username,
      payload.user.displayName,
      nextAvatar
    );

    if (payload.redirectTarget === 'reel_profile') {
      // Login from imchat reels redirects to her reel profile page (not imchat.im)
      setEntryGateDismissed(true);
      setShowAuthModal(false);
      setViewedCreatorId(null);
      setActiveTab('profile');
      showToast(`Welcome back, ${payload.user.displayName}`);
    } else {
      // Sign up from imchat keeps the imchat.im profile redirect panel open
      showToast('Signed up with imchat.im');
    }
  };

  const handleSignOut = async () => {
    if (user) {
      await signOut(auth);
    }
    void fetch(apiUrl('/api/imchat/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'fetch' },
    }).catch(() => {});
    setImchatSession(null);
    setMyProfile(null);
    saveBackgroundAppState({
      lastSignedInUid: null,
      lastSignedInName: null,
      lastSignedInHandle: null,
    });
    setGuestDismissed(Boolean(guestName));
    setActiveTab('home');
    showToast('Signed out');
  };

  const handleToggleFollow = async (targetId: string, targetHandle: string) => {
    const currentlyFollowing = followedIds.has(targetId);
    setFollowedIds((prev) => {
      const next = new Set(prev);
      if (currentlyFollowing) next.delete(targetId);
      else next.add(targetId);
      return next;
    });

    if (!user) {
      showToast(currentlyFollowing ? `Unfollowed ${targetHandle}` : `Following ${targetHandle}`);
      return;
    }

    const followId = `${user.uid}_${targetId}`;
    const path = `follows/${followId}`;
    try {
      if (currentlyFollowing) {
        await deleteDoc(doc(db, 'follows', followId));
      } else {
        await setDoc(doc(db, 'follows', followId), {
          followerId: user.uid,
          targetId,
          targetHandle: targetHandle.slice(0, 40),
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleToggleLike = async (video: VideoItem) => {
    const currentlyLiked = likedIds.has(video.id);
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (currentlyLiked) next.delete(video.id);
      else next.add(video.id);
      return next;
    });

    if (!video.isShowcase) {
      setUserVideos((prev) =>
        prev.map((v) =>
          v.id === video.id
            ? { ...v, likesCount: Math.max(0, v.likesCount + (currentlyLiked ? -1 : 1)) }
            : v
        )
      );
    }

    if (!user) return;

    const likeId = `${user.uid}_${video.id}`;
    try {
      if (currentlyLiked) {
        await deleteDoc(doc(db, 'reel_likes', likeId));
      } else {
        await setDoc(doc(db, 'reel_likes', likeId), {
          userId: user.uid,
          reelId: video.id,
          createdAt: serverTimestamp(),
        });
      }
      if (!video.isShowcase && video.visibility === 'public') {
        await updateDoc(doc(db, 'reels', video.id), {
          likesCount: Math.max(0, video.likesCount + (currentlyLiked ? -1 : 1)),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `reel_likes/${likeId}`);
    }
  };

  const handleToggleSave = async (video: VideoItem) => {
    const currentlySaved = savedIds.has(video.id);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (currentlySaved) next.delete(video.id);
      else next.add(video.id);
      return next;
    });
    showToast(currentlySaved ? 'Removed from Saved' : 'Saved to your profile');

    if (!user) return;

    const saveId = `${user.uid}_${video.id}`;
    try {
      if (currentlySaved) {
        await deleteDoc(doc(db, 'saved_reels', saveId));
      } else {
        await setDoc(doc(db, 'saved_reels', saveId), {
          userId: user.uid,
          reelId: video.id,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `saved_reels/${saveId}`);
    }
  };

  const handlePublishReel = async (draft: NewVideoDraft) => {
    const isFirebaseSignedIn = Boolean(user);
    const activeUid = user?.uid || imchatSession?.user.uid;
    if (!activeUid) {
      setShowAuthModal(true);
      return;
    }

    let username = myProfile?.handle || imchatSession?.user.username || '@creator';
    let authorName =
      myProfile?.displayName || user?.displayName || imchatSession?.user.displayName || 'Creator';
    let authorAvatar =
      myProfile?.avatarUrl ||
      sanitizeMediaUrl(user?.photoURL) ||
      '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

    let targetReelId = /^[a-zA-Z0-9_-]+$/.test(draft.reelId)
      ? draft.reelId
      : `reel_${Date.now()}`;

    let savedLocallyOnly = false;
    if (isFirebaseSignedIn && user) {
      try {
        const uploaded = await uploadReel({
          reelId: targetReelId,
          videoUrl: draft.mediaUrl,
          thumbnailUrl: draft.thumbnailUrl || draft.mediaUrl,
          title: draft.title,
          caption: draft.caption,
          visibility: draft.visibility,
          mediaType: draft.mediaType,
          postMode: draft.postMode,
          soundTitle: draft.soundTitle,
          durationLabel: draft.durationLabel,
          effectName: draft.effectName,
          authorName,
          authorAvatar,
          cachedProfile: myProfile
            ? {
                uid: user.uid,
                username: myProfile.handle,
                displayName: myProfile.displayName,
                profileImage: myProfile.avatarUrl,
                bio: myProfile.bio,
                category: myProfile.category,
                followersCount: myProfile.followersCount,
                followingCount: myProfile.followingCount,
                likesCount: myProfile.likesCount,
              }
            : undefined,
        });
        targetReelId = uploaded.reelId;
        username = uploaded.profile.username;
        authorName = uploaded.profile.displayName;
        authorAvatar = uploaded.profile.profileImage;
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          savedLocallyOnly = true;
        } else {
          throw err;
        }
      }
    }

    const createdItem: VideoItem = {
      id: targetReelId,
      authorId: activeUid,
      authorHandle: username,
      authorName,
      authorAvatar,
      title: draft.title,
      caption: draft.caption,
      mediaUrl: draft.mediaUrl,
      thumbnailUrl: draft.thumbnailUrl || draft.mediaUrl,
      visibility: draft.visibility,
      mediaType: draft.mediaType,
      postMode: draft.postMode,
      soundTitle: draft.soundTitle,
      durationLabel: draft.durationLabel,
      effectName: draft.effectName,
      isPublic: draft.visibility === 'public',
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      category: 'Community',
      isShowcase: false,
    };

    setUserVideos((prev) => {
      const next = [createdItem, ...prev.filter((item) => item.id !== createdItem.id)];
      saveLocalFallbackReels(next);
      return next;
    });

    if (user) {
      void user
        .getIdToken()
        .then((idToken) =>
          fetch(apiUrl('/api/imchat/sync-media'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: activeUid,
              username,
              displayName: authorName,
              profileImage: authorAvatar,
              videos: [
                {
                  id: createdItem.id,
                  title: createdItem.title,
                  caption: createdItem.caption,
                  videoUrl: createdItem.mediaUrl,
                  thumbnailUrl: createdItem.thumbnailUrl,
                  mediaType: createdItem.mediaType === 'photo' ? 'photo' : 'video',
                  durationLabel: createdItem.durationLabel,
                  soundTitle: createdItem.soundTitle,
                },
              ],
            }),
          })
        )
        .catch(() => {});
    }

    if (draft.shareToWeedchat) {
      await fetch(apiUrl('/api/weedchat/share'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: weedchatConfig.weedchatAppUrl,
          channel: weedchatConfig.weedchatChannel || '#general',
          senderHandle: weedchatConfig.weedchatHandle || username,
          senderName: authorName,
          text: `Just posted a new reel: "${draft.title}"`,
          videoCard: {
            videoId: createdItem.id,
            title: createdItem.title,
            authorHandle: createdItem.authorHandle,
            thumbnailUrl: createdItem.thumbnailUrl || authorAvatar,
          },
        }),
      }).catch(() => {});
    }

    setFeedFilter('trending');
    setActiveVideoIndex(0);
    setActiveTab('home');
    showToast(
      savedLocallyOnly
        ? 'Reel saved locally — daily database quota reached.'
        : 'Reel published!'
    );
  };

  const handleSaveWeedchatConfig = async (next: WeedchatConfig) => {
    setWeedchatConfig(next);
    localStorage.setItem('velvetreel_weedchat_config', JSON.stringify(next));

    if (!user) {
      showToast('imchat settings saved locally');
      return;
    }

    const path = `users/${user.uid}/private/settings`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'private', 'settings'), {
        uid: user.uid,
        email: (user.email || '').slice(0, 200),
        weedchatAppUrl: next.weedchatAppUrl.slice(0, 500),
        weedchatChannel: next.weedchatChannel.slice(0, 80),
        weedchatHandle: next.weedchatHandle.slice(0, 80),
        autoShareToWeedchat: next.autoShareToWeedchat,
        updatedAt: serverTimestamp(),
      });
      showToast('imchat connection saved');
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        showToast('imchat settings saved locally — database quota reached.');
        return;
      }
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleRecordWeedchatShare = async (
    video: VideoItem,
    message: string,
    deliveryStatus: 'relayed' | 'queued' | 'deep_link'
  ) => {
    showToast(`Shared "${video.title}" to imchat (${weedchatConfig.weedchatChannel || '#general'})`);
    if (!user) return;

    try {
      await addDoc(collection(db, 'weedchat_shares'), {
        senderId: user.uid,
        senderHandle: (myProfile?.handle || '@creator').slice(0, 40),
        reelId: video.id,
        reelTitle: video.title.slice(0, 160),
        weedchatChannel: (weedchatConfig.weedchatChannel || '#general').slice(0, 80),
        message: message.slice(0, 300),
        deliveryStatus,
        createdAt: serverTimestamp(),
      });
      if (!video.isShowcase && video.visibility === 'public') {
        await updateDoc(doc(db, 'reels', video.id), {
          sharesCount: video.sharesCount + 1,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'weedchat_shares');
    }
  };

  const requireGuestNameIfNeeded = useCallback((): boolean => {
    if (user || imchatSession || sanitizeGuestName(guestName)) {
      return true;
    }
    setForceGuestPrompt(true);
    setShowAuthModal(true);
    showToast('Please enter your name before continuing as a guest.');
    return false;
  }, [user, imchatSession, guestName, showToast]);

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVideo) return;
    if (!requireGuestNameIfNeeded()) return;
    const clean = commentText.trim();
    if (!clean) return;

    const guestOnly = !user && !imchatSession;
    const authorName = guestOnly
      ? guestName
      : myProfile?.displayName || user?.displayName || imchatSession?.user.displayName || 'Creator';
    const username = guestOnly
      ? ''
      : myProfile?.handle || imchatSession?.user.username || '@creator';

    const newComment: CommentItem = {
      id: `cmt_${Date.now()}`,
      videoId: activeVideo.id,
      authorId: user?.uid || imchatSession?.user.uid || 'guest_profile',
      authorName,
      authorHandle: username,
      authorAvatar:
        (guestOnly
          ? customAvatarsByUid['local_user'] || customAvatarsByUid['guest_profile']
          : myProfile?.avatarUrl) || undefined,
      text: clean,
      sharedToWeedchat: commentAlsoWeedchat,
      createdAtLabel: 'Just now',
      likesCount: 0,
      dislikesCount: 0,
      reactions: {},
    };

    setCommentsByVideo((prev) => ({
      ...prev,
      [activeVideo.id]: [newComment, ...(prev[activeVideo.id] || [])],
    }));
    setCommentText('');

    if (commentAlsoWeedchat) {
      void fetch(apiUrl('/api/weedchat/share'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: weedchatConfig.weedchatAppUrl,
          channel: weedchatConfig.weedchatChannel || '#general',
          senderHandle: guestOnly ? '' : weedchatConfig.weedchatHandle || username,
          senderName: authorName,
          text: `${clean} (on "${activeVideo.title}")`,
          videoCard: {
            videoId: activeVideo.id,
            title: activeVideo.title,
            authorHandle: activeVideo.authorHandle,
          },
        }),
      }).catch(() => {});
    }

    if (user && !activeVideo.isShowcase) {
      try {
        await addDoc(collection(db, 'reels', activeVideo.id, 'comments'), {
          reelId: activeVideo.id,
          userId: user.uid,
          authorName: authorName.slice(0, 60),
          username: username.slice(0, 40),
          text: clean.slice(0, 300),
          sharedToWeedchat: commentAlsoWeedchat,
          createdAt: serverTimestamp(),
        });
        if (activeVideo.visibility === 'public') {
          await updateDoc(doc(db, 'reels', activeVideo.id), {
            commentsCount: activeVideo.commentsCount + 1,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `reels/${activeVideo.id}/comments`);
      }
    }
  };

  const handleUploadAvatar = async (file: File, targetUid: string): Promise<string> => {
    const ownedUids = new Set(
      [user?.uid, imchatSession?.user.uid, myProfile?.uid].filter((v): v is string => Boolean(v))
    );
    const currentUid = user?.uid || imchatSession?.user.uid || myProfile?.uid || '';
    const isOnOwnProfile =
      !viewedCreatorId || ownedUids.has(viewedCreatorId);
    const isEditingSelf =
      ownedUids.size > 0 &&
      (!targetUid ||
        ownedUids.has(targetUid) ||
        (isOnOwnProfile && (targetUid === 'local_user' || targetUid === 'guest_profile')));
    if (!isAdmin && !isEditingSelf) {
      throw new Error('Only an admin can upload or change another content creator profile.');
    }
    const effectiveUid = isEditingSelf
      ? (targetUid && ownedUids.has(targetUid) ? targetUid : currentUid)
      : targetUid || currentUid;
    const nextUrl = await uploadProfileAvatarImage(file, { uid: effectiveUid });

    setCustomAvatarsByUid((prev) => {
      const updated = {
        ...prev,
        [effectiveUid]: nextUrl,
        ...(isEditingSelf ? { local_user: nextUrl, guest_profile: nextUrl } : {}),
      };
      customAvatarsRef.current = updated;
      try {
        localStorage.setItem('imchat_custom_avatars_v1', JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });

    setImchatAvatarByUid((prev) => ({ ...prev, [effectiveUid]: nextUrl }));
    const existingCustomCover = customCoversRef.current[effectiveUid];
    setMyProfile((prev) =>
      prev && (prev.uid === effectiveUid || isEditingSelf)
        ? { ...prev, avatarUrl: nextUrl, coverUrl: existingCustomCover || prev.coverUrl || nextUrl }
        : prev
    );
    setUserCreators((prev) => {
      const next = prev.map((c) =>
        c.uid === effectiveUid
          ? {
              ...c,
              avatarUrl: nextUrl,
              coverUrl: customCoversRef.current[effectiveUid] || c.coverUrl || nextUrl,
            }
          : c
      );
      saveLocalPublicCreators(next);
      return next;
    });
    setUserVideos((prev) => {
      const next = prev.map((v) =>
        v.authorId === effectiveUid ? { ...v, authorAvatar: nextUrl } : v
      );
      saveLocalFallbackReels(next);
      return next;
    });
    setImchatSession((prev) =>
      prev && (prev.user.uid === effectiveUid || isEditingSelf)
        ? { ...prev, user: { ...prev.user, profileImage: nextUrl } }
        : prev
    );

    if (
      user &&
      effectiveUid === user.uid &&
      !nextUrl.startsWith('data:') &&
      nextUrl.length <= 1000
    ) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          profileImage: nextUrl,
          updatedAt: serverTimestamp(),
        });
        clearCachedUserProfile(user.uid);
      } catch (err) {
        if (!isFirestoreQuotaError(err)) {
          console.warn('Avatar Firestore update deferred:', err);
        }
      }
    }

    if (user && effectiveUid !== 'guest_profile' && effectiveUid !== 'local_user') {
      const targetCreator = allCreators.find((c) => c.uid === effectiveUid);
      void user
        .getIdToken()
        .then((idToken) =>
          fetch(apiUrl('/api/imchat/sync-media'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: effectiveUid,
              username: targetCreator?.handle || myProfile?.handle || '',
              displayName: targetCreator?.displayName || myProfile?.displayName || 'Creator',
              profileImage: nextUrl,
              videos: [],
            }),
          })
        )
        .catch(() => {});
    }

    showToast('Profile image updated');
    return nextUrl;
  };

  const handleUploadCover = async (file: File, targetUid: string): Promise<string> => {
    const ownedUids = new Set(
      [user?.uid, imchatSession?.user.uid, myProfile?.uid].filter((v): v is string => Boolean(v))
    );
    const currentUid = user?.uid || imchatSession?.user.uid || myProfile?.uid || '';
    const isOnOwnProfile =
      !viewedCreatorId || ownedUids.has(viewedCreatorId);
    const isEditingSelf =
      ownedUids.size > 0 &&
      (!targetUid ||
        ownedUids.has(targetUid) ||
        (isOnOwnProfile && (targetUid === 'local_user' || targetUid === 'guest_profile')));
    if (!isAdmin && !isEditingSelf) {
      throw new Error('Only an admin can upload or change another content creator profile.');
    }
    const effectiveUid = isEditingSelf
      ? (targetUid && ownedUids.has(targetUid) ? targetUid : currentUid)
      : targetUid || currentUid;
    const nextUrl = await uploadProfileAvatarImage(file, { uid: effectiveUid });

    setCustomCoversByUid((prev) => {
      const updated = {
        ...prev,
        [effectiveUid]: nextUrl,
        ...(isEditingSelf ? { local_user: nextUrl, guest_profile: nextUrl } : {}),
      };
      customCoversRef.current = updated;
      try {
        localStorage.setItem('imchat_custom_covers_v1', JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });

    setMyProfile((prev) =>
      prev && (prev.uid === effectiveUid || isEditingSelf)
        ? { ...prev, coverUrl: nextUrl }
        : prev
    );
    setUserCreators((prev) => {
      const next = prev.map((c) => (c.uid === effectiveUid ? { ...c, coverUrl: nextUrl } : c));
      saveLocalPublicCreators(next);
      return next;
    });

    showToast('Profile cover updated');
    return nextUrl;
  };

  const handleSaveProfile = async (payload: ProfileSavePayload) => {
    const cleanName = payload.displayName.trim().slice(0, 60) || 'User';
    const rawHandle = payload.handle.trim();
    const pair = normalizeUsernamePair(
      rawHandle || myProfile?.handle || localUserMeta.handle || cleanName,
      'user'
    );
    const nextHandle = rawHandle
      ? pair.username
      : myProfile?.handle || localUserMeta.handle || pair.username;
    const cleanBio = payload.bio.trim().slice(0, 240);
    const cleanEmail = (payload.email ?? localUserMeta.email ?? user?.email ?? '').trim().slice(0, 200);
    const cleanLocation = (payload.location ?? localUserMeta.location ?? '').trim().slice(0, 80);
    const cleanZip = (payload.zipCode ?? localUserMeta.zipCode ?? '').trim().slice(0, 20);

    const updatedMeta: LocalUserMeta = {
      displayName: cleanName,
      handle: nextHandle,
      email: cleanEmail,
      location: cleanLocation,
      zipCode: cleanZip,
      bio: cleanBio,
    };
    setLocalUserMeta(updatedMeta);
    saveLocalUserMeta(updatedMeta);

    setGuestName(cleanName);
    setGuestBio(cleanBio);
    setGuestDismissed(true);
    try {
      localStorage.setItem('imchat_reels_guest_name', cleanName);
      localStorage.setItem('imchat_reels_guest_bio', cleanBio);
    } catch {
      // ignore storage errors
    }

    const activeUid = user?.uid || imchatSession?.user.uid;
    const cleanAvatar =
      sanitizeMediaUrl(payload.profileImage) ||
      (activeUid ? customAvatarsRef.current[activeUid] : customAvatarsRef.current['local_user']) ||
      myProfile?.avatarUrl ||
      '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

    if (!activeUid) {
      if (cleanAvatar) {
        setCustomAvatarsByUid((prev) => {
          const updated = {
            ...prev,
            local_user: cleanAvatar,
            guest_profile: cleanAvatar,
          };
          customAvatarsRef.current = updated;
          try {
            localStorage.setItem('imchat_custom_avatars_v1', JSON.stringify(updated));
          } catch {
            // ignore storage errors
          }
          return updated;
        });
        setImchatAvatarByUid((prev) => ({
          ...prev,
          local_user: cleanAvatar,
          guest_profile: cleanAvatar,
        }));
      }
      showToast('Profile saved');
      return;
    }

    let finalHandle = nextHandle;
    let finalName = cleanName;

    if (user) {
      const updated = await updateUserProfileWithHandle({
        uid: user.uid,
        displayName: cleanName,
        handle: nextHandle,
        currentHandle: myProfile?.handle || nextHandle,
        bio: cleanBio,
        profileImage: cleanAvatar,
      });
      finalHandle = updated.username;
      finalName = updated.displayName;
      if (updated.username !== updatedMeta.handle) {
        const syncedMeta = { ...updatedMeta, handle: updated.username };
        setLocalUserMeta(syncedMeta);
        saveLocalUserMeta(syncedMeta);
      }
      if (cleanEmail && cleanEmail !== (user.email || '')) {
        try {
          await setDoc(
            doc(db, 'users', user.uid, 'private', 'settings'),
            {
              uid: user.uid,
              email: cleanEmail,
              weedchatAppUrl: weedchatConfig.weedchatAppUrl.slice(0, 500),
              weedchatChannel: weedchatConfig.weedchatChannel.slice(0, 80),
              weedchatHandle: finalHandle.slice(0, 80),
              autoShareToWeedchat: weedchatConfig.autoShareToWeedchat,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // Non-fatal if private settings doc is unavailable
        }
      }
    }

    const baseProfile: CreatorItem = myProfile || {
      uid: activeUid,
      handle: finalHandle,
      displayName: finalName,
      category: 'User',
      bio: cleanBio,
      avatarUrl: cleanAvatar,
      coverUrl: cleanAvatar,
      followersCount: 0,
      followingCount: followedIds.size,
      likesCount: likedIds.size,
    };

    const preservedCover =
      customCoversRef.current[activeUid] ||
      baseProfile.coverUrl ||
      cleanAvatar;

    const next: CreatorItem = {
      ...baseProfile,
      displayName: finalName,
      handle: finalHandle,
      bio: cleanBio,
      email: cleanEmail,
      location: cleanLocation,
      zipCode: cleanZip,
      category: baseProfile.category === 'Guest' ? 'User' : baseProfile.category || 'User',
      avatarUrl: cleanAvatar,
      coverUrl: preservedCover,
    };

    setMyProfile(next);
    setImchatAvatarByUid((prev) => ({ ...prev, [activeUid]: cleanAvatar }));
    setUserCreators((prev) =>
      prev.map((c) => (c.uid === activeUid ? { ...c, ...next } : c))
    );
    setUserVideos((prev) =>
      prev.map((v) =>
        v.authorId === activeUid
          ? {
              ...v,
              authorName: finalName,
              authorHandle: finalHandle,
              authorAvatar: cleanAvatar,
            }
          : v
      )
    );
    setImchatSession((prev) =>
      prev
        ? {
            ...prev,
            user: {
              ...prev.user,
              displayName: finalName,
              username: finalHandle,
              email: cleanEmail || prev.user.email,
              bio: cleanBio,
              profileImage: cleanAvatar,
            },
          }
        : prev
    );

    if (cleanAvatar !== baseProfile.avatarUrl) {
      setCustomAvatarsByUid((prev) => {
        const updated = { ...prev, [activeUid]: cleanAvatar };
        customAvatarsRef.current = updated;
        try {
          localStorage.setItem('imchat_custom_avatars_v1', JSON.stringify(updated));
        } catch {
          // ignore storage errors
        }
        return updated;
      });
    }

    if (user) {
      void user
        .getIdToken()
        .then((idToken) =>
          fetch(apiUrl('/api/imchat/sync-media'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              uid: activeUid,
              username: finalHandle,
              displayName: finalName,
              profileImage: cleanAvatar,
              videos: [],
            }),
          })
        )
        .catch(() => {});
    }

    showToast('Profile saved');
  };

  const handleJumpToVideo = (videoId: string) => {
    setFeedFilter('trending');
    const idx = allVideos.findIndex((v) => v.id === videoId);
    if (idx >= 0) {
      setActiveVideoIndex(idx);
      setActiveTab('home');
      setMobileSheetOpen(false);
    }
  };

  const openCreatorProfile = (creatorId: string) => {
    setViewedCreatorId(creatorId);
    setActiveTab('profile');
  };

  const isAuthenticated = Boolean(user || imchatSession);
  const isGuestSession = !isAuthenticated && Boolean(guestName);
  const authenticatedUid = user?.uid || imchatSession?.user.uid || null;
  const isAdmin = isAdminUser(user?.email, user?.emailVerified);

  // Profile target resolution — always identify users as Users with their chosen name & handle
  const activeProfileCreator: CreatorItem = useMemo(() => {
    if (viewedCreatorId) {
      const found =
        allCreators.find((c) => c.uid === viewedCreatorId) || SHOWCASE_CREATORS[0];
      const av = customAvatarsByUid[found.uid] || imchatAvatarByUid[found.uid];
      const cov = customCoversByUid[found.uid];
      return {
        ...found,
        ...(av ? { avatarUrl: av } : {}),
        ...(cov ? { coverUrl: cov } : av ? { coverUrl: av } : {}),
      };
    }
    if (myProfile) {
      const av = customAvatarsByUid[myProfile.uid] || imchatAvatarByUid[myProfile.uid];
      const cov = customCoversByUid[myProfile.uid];
      return {
        ...myProfile,
        displayName: localUserMeta.displayName || myProfile.displayName,
        handle: localUserMeta.handle || myProfile.handle,
        email: localUserMeta.email || myProfile.email || user?.email || imchatSession?.user.email || '',
        location: localUserMeta.location || myProfile.location || '',
        zipCode: localUserMeta.zipCode || myProfile.zipCode || '',
        bio: localUserMeta.bio || myProfile.bio,
        category: myProfile.category === 'Guest' ? 'User' : myProfile.category || 'User',
        ...(av ? { avatarUrl: av } : {}),
        ...(cov ? { coverUrl: cov } : av ? { coverUrl: av } : {}),
      };
    }
    const resolvedUid = authenticatedUid || 'local_user';
    const localAvatar =
      (authenticatedUid ? customAvatarsByUid[authenticatedUid] : '') ||
      customAvatarsByUid['local_user'] ||
      customAvatarsByUid['guest_profile'] ||
      (authenticatedUid ? imchatAvatarByUid[authenticatedUid] : '') ||
      imchatAvatarByUid['local_user'] ||
      imchatAvatarByUid['guest_profile'] ||
      '/src/assets/images/creator_jenny_festival_1797511360912.jpg';
    const localCover =
      (authenticatedUid ? customCoversByUid[authenticatedUid] : '') ||
      customCoversByUid['local_user'] ||
      customCoversByUid['guest_profile'] ||
      localAvatar;
    const resolvedName =
      localUserMeta.displayName || user?.displayName || imchatSession?.user.displayName || guestName || 'User';
    const resolvedHandle =
      localUserMeta.handle ||
      imchatSession?.user.username ||
      (resolvedName !== 'User'
        ? normalizeUsernamePair(resolvedName, 'user').username
        : '@user');
    return {
      uid: resolvedUid,
      handle: resolvedHandle,
      displayName: resolvedName,
      category: imchatSession?.user.category || 'Personal User',
      bio: localUserMeta.bio || imchatSession?.user.bio || guestBio || '',
      email: localUserMeta.email || user?.email || imchatSession?.user.email || '',
      location: localUserMeta.location || '',
      zipCode: localUserMeta.zipCode || '',
      avatarUrl: localAvatar,
      coverUrl: localCover,
      followersCount: 0,
      followingCount: followedIds.size,
      likesCount: likedIds.size,
    };
  }, [
    viewedCreatorId,
    authenticatedUid,
    allCreators,
    myProfile,
    customAvatarsByUid,
    customCoversByUid,
    imchatAvatarByUid,
    localUserMeta,
    user?.email,
    user?.displayName,
    imchatSession?.user.email,
    imchatSession?.user.displayName,
    imchatSession?.user.username,
    imchatSession?.user.category,
    imchatSession?.user.bio,
    guestName,
    guestBio,
    followedIds.size,
    likedIds.size,
  ]);

  const isViewingOwnProfile =
    !viewedCreatorId ||
    (Boolean(user?.uid) && viewedCreatorId === user?.uid) ||
    (Boolean(imchatSession?.user.uid) && viewedCreatorId === imchatSession?.user.uid) ||
    (Boolean(myProfile?.uid) && viewedCreatorId === myProfile?.uid);

  // When switching to a different creator profile, fetch their latest imchat avatar & media videos
  useEffect(() => {
    if (activeTab !== 'profile') return;
    if (
      !activeProfileCreator.uid ||
      activeProfileCreator.uid === 'guest_profile' ||
      activeProfileCreator.uid === 'local_user'
    ) {
      return;
    }
    void syncProfileMediaFromImchat(
      activeProfileCreator.uid,
      activeProfileCreator.handle,
      activeProfileCreator.displayName,
      activeProfileCreator.avatarUrl
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeProfileCreator.uid]);

  const profileVideos = useMemo(
    () =>
      allVideos.filter((v) =>
        isViewingOwnProfile && !authenticatedUid
          ? v.authorId === 'creator_jenny_wilson'
          : v.authorId === activeProfileCreator.uid
      ),
    [allVideos, activeProfileCreator.uid, isViewingOwnProfile, authenticatedUid]
  );

  const profileLikedVideos = useMemo(
    () => allVideos.filter((v) => likedIds.has(v.id)),
    [allVideos, likedIds]
  );

  const profileSavedVideos = useMemo(
    () => allVideos.filter((v) => savedIds.has(v.id)),
    [allVideos, savedIds]
  );

  // Search filtering
  const categories = ['All', 'Beauty & Wellness', 'Live Music', 'Lifestyle', 'Choreography', 'Street & Style', 'DJ & Vinyl', 'Community'];
  const filteredSearchVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allVideos.filter((v) => {
      const catMatch = searchCategory === 'All' || v.category === searchCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.authorName.toLowerCase().includes(q) ||
        v.authorHandle.toLowerCase().includes(q) ||
        v.soundTitle.toLowerCase().includes(q)
      );
    });
  }, [allVideos, searchQuery, searchCategory]);

  const filteredSearchCreators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCreators.filter((c) => {
      const catMatch = searchCategory === 'All' || c.category === searchCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        c.displayName.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.bio.toLowerCase().includes(q)
      );
    });
  }, [allCreators, searchQuery, searchCategory]);

  const activeComments = activeVideo ? commentsByVideo[activeVideo.id] || [] : [];

  return (
    <div
      className="min-h-screen bg-[#09090D] dark:bg-[#09090D] text-white flex flex-col lg:flex-row transition-colors duration-200"
      style={{
        backgroundColor: theme === 'dark' ? '#09090D' : '#FFFFFF',
        color: theme === 'dark' ? '#FFFFFF' : '#0F172A',
      }}
    >
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0D0D13] p-5 sticky top-0 h-screen">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('home');
                setFeedFilter('trending');
              }}
              className="font-display text-xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5"
            >
              <span className="w-8 h-8 rounded-xl bg-[#9B1FE8] flex items-center justify-center text-white shadow-lg shadow-[#9B1FE8]/30">
                <Play className="w-4 h-4 fill-white translate-x-0.5" />
              </span>
              <span>imchat</span>
            </button>
          </div>

          <nav className="space-y-1">
            {[
              { id: 'home' as const, label: 'For You Feed', icon: Home },
              { id: 'trending' as const, label: 'Trending Creators', icon: Flame },
              { id: 'following' as const, label: 'Following', icon: Users },
              { id: 'search' as const, label: 'Discover', icon: Compass },
              { id: 'create' as const, label: 'Create Reel', icon: Plus },
              { id: 'profile' as const, label: 'Profile', icon: UserIcon },
            ].map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id === 'profile') {
                      setViewedCreatorId(null);
                      if (!isAuthenticated) {
                        setForceGuestPrompt(false);
                        setAuthInitialTab('login');
                        setShowAuthModal(true);
                        return;
                      }
                    }
                    setActiveTab(id);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl text-sm font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#9B1FE8]/12 dark:bg-[#9B1FE8]/18 text-[#7C3AED] dark:text-white border border-[#9B1FE8]/30 dark:border-[#9B1FE8]/40'
                      : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-[#9B1FE8] dark:text-[#D946EF]' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setFeedFilter('live');
                setActiveVideoIndex(0);
                setActiveTab('home');
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl text-sm font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'home' && feedFilter === 'live'
                  ? 'bg-[#9B1FE8]/12 dark:bg-[#9B1FE8]/18 text-[#7C3AED] dark:text-white border border-[#9B1FE8]/30 dark:border-[#9B1FE8]/40'
                  : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
              }`}
            >
              <Radio className="w-5 h-5 shrink-0 text-[#9B1FE8] dark:text-[#E040FB]" />
              <span>Live Stages</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl text-sm font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'admin'
                    ? 'bg-[#9B1FE8]/12 dark:bg-[#9B1FE8]/18 text-[#7C3AED] dark:text-white border border-[#9B1FE8]/30 dark:border-[#9B1FE8]/40'
                    : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
                }`}
              >
                <ShieldAlert className="w-5 h-5 shrink-0 text-[#9B1FE8] dark:text-[#D946EF]" />
                <span>Media Admin</span>
              </button>
            )}
          </nav>
        </div>

        {/* Bottom imchat.im Message & Account Quick Card */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() =>
              openMessagesPage(
                activeVideo
                  ? {
                      name: activeVideo.authorName,
                      handle: activeVideo.authorHandle,
                      avatarUrl: activeVideo.authorAvatar,
                      video: activeVideo,
                    }
                  : undefined
              )
            }
            className="w-full py-2.5 px-4 rounded-2xl bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#9B1FE8]/25"
          >
            <MessageSquareText className="w-4 h-4" />
            <span>Message</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerTab('weedchat');
              setMobileSheetOpen(true);
            }}
            className="w-full rounded-2xl bg-white dark:bg-[#161620] hover:bg-slate-100 dark:hover:bg-[#1D1D2A] border border-slate-200 dark:border-white/10 p-3.5 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#9B1FE8] dark:text-[#D946EF]" />
                <span>imchat Messages</span>
              </span>
              <span className="text-[11px] font-semibold text-[#9B1FE8] dark:text-[#D946EF]">
                {weedchatConfig.weedchatAppUrl ? 'Linked' : 'Connect'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-white/55 mt-1 truncate">
              {weedchatConfig.weedchatAppUrl || DEFAULT_IMCHAT_URL}
            </p>
          </button>

          {isAuthenticated || isGuestSession ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setViewedCreatorId(null);
                  setActiveTab('profile');
                }}
                className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-slate-200/70 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors text-left"
              >
                <MediaThumb
                  src={
                    (isGuestSession
                      ? customAvatarsByUid['local_user'] || customAvatarsByUid['guest_profile']
                      : myProfile?.avatarUrl) ||
                    '/src/assets/images/creator_jenny_festival_1797511360912.jpg'
                  }
                  alt={
                    (isGuestSession ? localUserMeta.displayName || guestName : myProfile?.displayName) || 'Profile'
                  }
                  className="w-10 h-10 rounded-full object-cover shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {isGuestSession
                      ? localUserMeta.displayName || guestName
                      : localUserMeta.displayName ||
                        myProfile?.displayName ||
                        user?.displayName ||
                        imchatSession?.user.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-white/55 truncate">
                    {localUserMeta.handle ||
                      myProfile?.handle ||
                      imchatSession?.user.username ||
                      '@user'}
                  </p>
                </div>
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 flex flex-col relative">
        {/* Mobile Top Bar for Subviews or Home Feed Filter Tabs */}
        {activeTab === 'home' ? (
          <header className="fixed lg:sticky top-0 inset-x-0 z-30 flex items-center justify-center px-4 py-3 lg:py-3.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent lg:bg-white/95 lg:dark:bg-[#09090D]/90 lg:bg-none lg:border-b lg:border-slate-200 lg:dark:border-white/8 lg:backdrop-blur-md">
            <span
              className="absolute left-3.5 top-1/2 -translate-y-1/2 px-3.5 py-1 rounded-full text-[11px] font-bold tracking-[0.12em] text-white uppercase shadow-md pointer-events-none select-none"
              style={{
                background: 'linear-gradient(90deg, #FB923C 0%, #F43F5E 55%, #EC4899 100%)',
              }}
            >
              REELS
            </span>
            <div className="flex items-center gap-5">
              {(
                [
                  { id: 'trending', label: 'Trending' },
                  { id: 'live', label: 'Live' },
                  { id: 'following', label: 'Following' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFeedFilter(tab.id);
                    setActiveVideoIndex(0);
                  }}
                  className={`pb-1 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                    feedFilter === tab.id
                      ? 'text-white lg:text-slate-900 lg:dark:text-white border-[#9B1FE8]'
                      : 'text-white/65 lg:text-slate-500 lg:dark:text-white/60 border-transparent hover:text-white lg:hover:text-slate-900 lg:dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </header>
        ) : activeTab === 'messages' || activeTab === 'profile' || activeTab === 'search' ? null : (
          <header className="sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-[#09090D]/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10 lg:hidden">
            <span className="font-display text-base font-bold text-slate-900 dark:text-white">
              imchat
            </span>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                    activeTab === 'admin'
                      ? 'bg-[#9B1FE8] text-white'
                      : 'bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-[#9B1FE8] dark:text-[#E040FB]" />
                  <span>Admin</span>
                </button>
              )}
              {activeTab !== 'create' && (
                <button
                  type="button"
                  onClick={() =>
                    openMessagesPage(
                      activeVideo
                        ? {
                            name: activeVideo.authorName,
                            handle: activeVideo.authorHandle,
                            avatarUrl: activeVideo.authorAvatar,
                            video: activeVideo,
                          }
                        : undefined
                    )
                  }
                  className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-white/10 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5"
                >
                  <MessageSquareText className="w-3.5 h-3.5 text-[#9B1FE8] dark:text-[#D946EF]" />
                  <span>Message</span>
                </button>
              )}
            </div>
          </header>
        )}

        {/* Screen 1: Vertical Short Video Feed */}
        {activeTab === 'home' && activeVideo && (
          <div
            onWheel={(e) => {
              const now = Date.now();
              if (now - wheelLockRef.current < 450) return;
              if (Math.abs(e.deltaY) > 36) {
                wheelLockRef.current = now;
                if (e.deltaY > 0) {
                  setActiveVideoIndex((i) => Math.min(feedVideos.length - 1, i + 1));
                } else {
                  setActiveVideoIndex((i) => Math.max(0, i - 1));
                }
              }
            }}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartYRef.current === null) return;
              const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
              const delta = touchStartYRef.current - endY;
              if (delta > 50) {
                setActiveVideoIndex((i) => Math.min(feedVideos.length - 1, i + 1));
              } else if (delta < -50) {
                setActiveVideoIndex((i) => Math.max(0, i - 1));
              }
              touchStartYRef.current = null;
            }}
            style={{ height: 'var(--app-vh, 100dvh)' }}
            className="flex-1 flex items-center justify-center p-0 lg:p-5 lg:!h-[calc(var(--app-vh,100dvh)-58px)] overflow-hidden"
          >
            <div className="w-full h-full max-w-full lg:w-auto lg:h-full lg:max-h-[min(780px,100%)] aspect-[9/16]">
              <ReelPlayer
                video={activeVideo}
                isLiked={likedIds.has(activeVideo.id)}
                isSaved={savedIds.has(activeVideo.id)}
                isFollowing={followedIds.has(activeVideo.authorId)}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onToggleFollow={handleToggleFollow}
                onOpenComments={() => {
                  if (!isAuthenticated) {
                    setForceGuestPrompt(false);
                    setAuthInitialTab('login');
                    setShowAuthModal(true);
                    return;
                  }
                  recordBackgroundActivity('comment', activeVideo.id);
                  setDrawerTab('comments');
                  setMobileSheetOpen(true);
                }}
                onShareWeedchat={(vid) => {
                  setPendingShareVideo(vid);
                  setDrawerTab('weedchat');
                  setMobileSheetOpen(true);
                }}
                onOpenCreator={openCreatorProfile}
                onPrev={() => setActiveVideoIndex((i) => Math.max(0, i - 1))}
                onNext={() =>
                  setActiveVideoIndex((i) => Math.min(feedVideos.length - 1, i + 1))
                }
                hasPrev={clampedIndex > 0}
                hasNext={clampedIndex < feedVideos.length - 1}
              />
            </div>
          </div>
        )}

        {/* Screen 2: Trending Creators (center screenshot) */}
        {activeTab === 'trending' && (
          <div className="w-full max-w-5xl mx-auto px-4 pt-6 pb-24 lg:pb-10 space-y-6">
            <div className="text-center space-y-1.5">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                Trending creators
              </h1>
              <p className="text-sm text-slate-600 dark:text-white/60">
                Follow an account and see their latest videos here
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {allCreators.slice(0, 6).map((creator) => {
                const isFollowing = followedIds.has(creator.uid);
                return (
                  <div
                    key={creator.uid}
                    className="relative aspect-[3/4] rounded-[28px] overflow-hidden bg-slate-200 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 group"
                  >
                    <button
                      type="button"
                      onClick={() => openCreatorProfile(creator.uid)}
                      aria-label={`Open ${creator.displayName}`}
                      className="absolute inset-0 w-full h-full"
                    >
                      <MediaThumb
                        src={creator.coverUrl}
                        alt={creator.displayName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    </button>

                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-transparent" />

                    <div className="absolute inset-x-0 bottom-0 p-5 flex flex-col items-center text-center space-y-2.5">
                      <button
                        type="button"
                        onClick={() => openCreatorProfile(creator.uid)}
                        className="w-16 h-16 rounded-full overflow-hidden border-2 border-white shadow-lg"
                      >
                        <MediaThumb
                          src={creator.avatarUrl}
                          alt={creator.displayName}
                          className="w-full h-full object-cover"
                        />
                      </button>

                      <div>
                        <h3 className="font-display text-lg font-bold text-white">
                          {creator.displayName}
                        </h3>
                        <p className="text-xs text-white/75 tabular-nums">
                          {creator.category} <span aria-hidden="true">·</span>{' '}
                          {formatCompactCount(creator.followersCount)} Followers
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleFollow(creator.uid, creator.handle)}
                          className={`px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                            isFollowing
                              ? 'bg-white/15 text-white hover:bg-white/25'
                              : 'bg-[#9B1FE8] text-white hover:bg-[#AD38F5] shadow-lg shadow-[#9B1FE8]/30'
                          }`}
                        >
                          {!isFollowing && <Plus className="w-3.5 h-3.5" />}
                          <span>{isFollowing ? 'Following' : 'Follow'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            openMessagesPage({
                              name: creator.displayName,
                              handle: creator.handle,
                              avatarUrl: creator.avatarUrl,
                            })
                          }
                          className="px-4 py-2 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <MessageSquareText className="w-3.5 h-3.5 text-[#E040FB]" />
                          <span>Message</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Screen 3: Following List (top-right screenshot) */}
        {activeTab === 'following' && (
          <div className="w-full max-w-3xl mx-auto px-4 pt-6 pb-24 lg:pb-10 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Following</h1>
                <p className="text-xs text-slate-600 dark:text-white/60 mt-0.5 tabular-nums">
                  {followedIds.size} creators followed
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFeedFilter('following');
                  setActiveVideoIndex(0);
                  setActiveTab('home');
                }}
                className="px-4 py-2 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold whitespace-nowrap transition-colors"
              >
                Watch Following Feed
              </button>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-white/8 bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl overflow-hidden shadow-sm dark:shadow-none">
              {allCreators.map((creator) => {
                const isFollowing = followedIds.has(creator.uid);
                return (
                  <div
                    key={creator.uid}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openCreatorProfile(creator.uid)}
                      className="flex items-center gap-3.5 min-w-0 text-left flex-1"
                    >
                      <MediaThumb
                        src={creator.avatarUrl}
                        alt={creator.displayName}
                        className="w-12 h-12 rounded-full object-cover shrink-0 border border-slate-200 dark:border-white/15"
                      />
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                          {creator.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-white/60 truncate tabular-nums">
                          {creator.handle ? (
                            <>
                              {creator.handle} <span aria-hidden="true">·</span>{' '}
                            </>
                          ) : null}
                          {formatCompactCount(creator.followersCount)} Followers
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openMessagesPage({
                            name: creator.displayName,
                            handle: creator.handle,
                            avatarUrl: creator.avatarUrl,
                          })
                        }
                        aria-label={`Message ${creator.displayName}`}
                        className="px-3.5 py-2 rounded-full bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <MessageSquareText className="w-3.5 h-3.5 text-[#9B1FE8] dark:text-[#D946EF]" />
                        <span>Message</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleFollow(creator.uid, creator.handle)}
                        className={`min-w-[92px] px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          isFollowing
                            ? 'bg-slate-200 dark:bg-[#252531] text-slate-800 dark:text-white/90 hover:bg-slate-300 dark:hover:bg-[#313140]'
                            : 'bg-[#9B1FE8] text-white hover:bg-[#AD38F5]'
                        }`}
                      >
                        {isFollowing ? 'Unfollow' : 'Follow'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Screen 4: Search & Discover */}
        {activeTab === 'search' && (
          <div className="w-full max-w-5xl mx-auto px-4 pt-4 sm:pt-6 pb-24 lg:pb-10 space-y-4">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-white/45 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search creators, reels, sounds, or handles..."
                className="w-full pl-11 pr-4 py-3.5 rounded-2xl bg-slate-50 dark:bg-[#131218] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/45 focus:outline-none focus:border-[#9B1FE8]"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSearchCategory(cat)}
                  className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    searchCategory === cat
                      ? 'bg-[#9B1FE8] text-white'
                      : 'bg-slate-100 dark:bg-[#16151C] text-slate-700 dark:text-white/80 border border-slate-200 dark:border-white/10 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredSearchVideos.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500 dark:text-white/50">
                No reels match "{searchQuery}".
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {filteredSearchVideos.map((vid) => (
                  <button
                    key={vid.id}
                    type="button"
                    onClick={() => handleJumpToVideo(vid.id)}
                    className="group relative aspect-[3/4.3] rounded-[20px] overflow-hidden bg-slate-200 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-left"
                  >
                    {vid.mediaType === 'video' && !parseExternalMediaUrl(vid.mediaUrl)?.isEmbed ? (
                      <video
                        src={vid.mediaUrl}
                        poster={vid.thumbnailUrl || undefined}
                        muted
                        playsInline
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <MediaThumb
                        src={vid.thumbnailUrl || vid.mediaUrl}
                        alt={vid.title}
                        fallbackLabel={vid.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 space-y-0.5">
                      <p className="text-[13px] font-bold text-white truncate">{vid.title}</p>
                      <p className="text-[11px] text-white/75 truncate">
                        {vid.authorHandle} · {formatCompactCount(vid.likesCount)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-6 mt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Creators on imchat
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-white/55 tabular-nums">
                    {filteredSearchCreators.length} active profiles
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('trending')}
                  className="text-xs font-semibold text-[#9B1FE8] dark:text-[#D946EF] hover:underline whitespace-nowrap shrink-0"
                >
                  View all
                </button>
              </div>

              {filteredSearchCreators.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-white/50">
                  No creators match "{searchQuery}".
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredSearchCreators.map((creator) => {
                    const isFollowing = followedIds.has(creator.uid);
                    return (
                      <div
                        key={creator.uid}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-[#131218] border border-slate-200 dark:border-white/10"
                      >
                        <button
                          type="button"
                          onClick={() => openCreatorProfile(creator.uid)}
                          className="flex items-center gap-3 min-w-0 text-left flex-1"
                        >
                          <MediaThumb
                            src={creator.avatarUrl}
                            alt={creator.displayName}
                            className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200 dark:border-white/15"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {creator.displayName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-white/55 truncate tabular-nums">
                              {creator.handle} <span aria-hidden="true">·</span>{' '}
                              {formatCompactCount(creator.followersCount)}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleFollow(creator.uid, creator.handle)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                            isFollowing
                              ? 'bg-slate-200 dark:bg-[#252531] text-slate-800 dark:text-white/90 hover:bg-slate-300 dark:hover:bg-[#313140]'
                              : 'bg-[#9B1FE8] text-white hover:bg-[#AD38F5]'
                          }`}
                        >
                          {isFollowing ? 'Following' : 'Follow'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Screen 5: Create Studio */}
        {activeTab === 'create' && (
          <CreateStudio
            userId={authenticatedUid}
            isSignedIn={isAuthenticated}
            onRequireAuth={() => setShowAuthModal(true)}
            onPublish={handlePublishReel}
            onCancel={() => setActiveTab('home')}
          />
        )}

        {/* Screen 6: Profile */}
        {activeTab === 'profile' && (
          <ProfileView
            creator={activeProfileCreator}
            isOwnProfile={isViewingOwnProfile}
            isSignedIn={isAuthenticated}
            canUploadAvatar={isAdmin}
            isFollowing={followedIds.has(activeProfileCreator.uid)}
            theme={theme}
            onToggleTheme={toggleTheme}
            appearanceColor={appearanceColor}
            onChangeAppearanceColor={setAppearanceColor}
            isAdmin={isAdmin}
            onOpenAdminAppearance={() => {
              setAdminInitialSubTab('appearance');
              setActiveTab('admin');
            }}
            videos={profileVideos}
            likedVideos={profileLikedVideos}
            savedVideos={profileSavedVideos}
            onBack={viewedCreatorId ? () => setViewedCreatorId(null) : undefined}
            onToggleFollow={handleToggleFollow}
            onSelectVideo={(vid) => handleJumpToVideo(vid.id)}
            onSaveProfile={handleSaveProfile}
            onUploadAvatar={handleUploadAvatar}
            onUploadCover={handleUploadCover}
            onSyncImchatMedia={() =>
              syncProfileMediaFromImchat(
                activeProfileCreator.uid,
                activeProfileCreator.handle,
                activeProfileCreator.displayName,
                activeProfileCreator.avatarUrl
              )
            }
            onOpenMessages={(recipient) => openMessagesPage(recipient)}
            onSignInClick={() => {
              setForceGuestPrompt(false);
              setShowAuthModal(true);
            }}
            onSignOutClick={handleSignOut}
          />
        )}

        {/* Screen 7: Media Admin Panel */}
        {activeTab === 'admin' && isAdmin && (
          <AdminPanel
            currentUser={user}
            reels={allVideos}
            creators={allCreators}
            initialSubTab={adminInitialSubTab}
            onReelDeleted={(reelId, mediaUrl) => {
              setUserVideos((prev) => prev.filter((v) => v.id !== reelId));
              setImchatSyncedVideos((prev) =>
                prev.filter((v) => v.id !== reelId && (!mediaUrl || v.mediaUrl !== mediaUrl))
              );
            }}
            onProfileUploaded={(created) => {
              setUserCreators((prev) => {
                const rest = prev.filter((c) => c.uid !== created.uid);
                return [created, ...rest];
              });
              setImchatAvatarByUid((prev) => ({
                ...prev,
                [created.uid]: created.avatarUrl,
              }));
            }}
            onReelCreated={(video) => {
              setUserVideos((prev) => [video, ...prev]);
            }}
            appearanceColor={appearanceColor}
            onChangeAppearanceColor={setAppearanceColor}
            theme={theme}
            onToggleTheme={toggleTheme}
            onToast={showToast}
          />
        )}
        {/* Screen 8: In-App Message Page */}
        {activeTab === 'messages' && (
          <MessagesPage
            recipient={messageRecipient}
            creators={allCreators}
            activeVideo={activeVideo}
            currentUserName={
              isGuestSession
                ? guestName
                : myProfile?.displayName || user?.displayName || 'Nick Hamilton'
            }
            currentUserHandle={isGuestSession ? '' : myProfile?.handle || '@creator'}
            isGuest={isGuestSession}
            imchatAppUrl={weedchatConfig.weedchatAppUrl}
            channel={weedchatConfig.weedchatChannel}
            onSelectRecipient={(next) => setMessageRecipient(next)}
            onBack={() => setActiveTab(previousTab)}
            onJumpToVideo={handleJumpToVideo}
            onRecordShare={handleRecordWeedchatShare}
            onToast={showToast}
          />
        )}
      </main>

      {/* Desktop Right Interactive Panel: imchat Messages + Reel Comments */}
      {activeTab !== 'messages' && (
      <aside className="hidden xl:flex w-96 shrink-0 flex-col border-l border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#14141B] sticky top-0 h-screen">
        <div className="flex border-b border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setDrawerTab('weedchat')}
            className={`flex-1 py-3.5 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors ${
              drawerTab === 'weedchat'
                ? 'text-slate-900 dark:text-white border-[#9B1FE8]'
                : 'text-slate-500 dark:text-white/55 border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4 text-[#9B1FE8] dark:text-[#D946EF]" />
            <span>imchat.im</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!isAuthenticated) {
                setForceGuestPrompt(false);
                setAuthInitialTab('login');
                setShowAuthModal(true);
                return;
              }
              setDrawerTab('comments');
            }}
            className={`flex-1 py-3.5 text-xs font-semibold flex items-center justify-center gap-2 border-b-2 transition-colors ${
              drawerTab === 'comments'
                ? 'text-slate-900 dark:text-white border-[#9B1FE8]'
                : 'text-slate-500 dark:text-white/55 border-transparent hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Comments ({activeComments.length})</span>
          </button>
        </div>

        <div className="flex-1 min-h-0">
          {drawerTab === 'weedchat' ? (
            <WeedchatBridge
              config={weedchatConfig}
              onSaveConfig={handleSaveWeedchatConfig}
              activeVideo={activeVideo}
              pendingShareVideo={pendingShareVideo}
              onClearPendingShare={() => setPendingShareVideo(null)}
              onJumpToVideo={handleJumpToVideo}
              currentUserHandle={isGuestSession ? '' : myProfile?.handle || '@creator'}
              currentUserName={
                isGuestSession
                  ? guestName
                  : myProfile?.displayName || user?.displayName || 'Creator'
              }
              isGuest={isGuestSession}
              onRecordShare={handleRecordWeedchatShare}
              onOpenMessages={() => openMessagesPage()}
            />
          ) : (
            <CommentsPanel
              videoId={activeVideo?.id || 'default'}
              comments={activeComments}
              currentUserName={
                isGuestSession
                  ? guestName
                  : myProfile?.displayName || user?.displayName || imchatSession?.user.displayName || 'Creator'
              }
              currentUserHandle={
                isGuestSession ? '' : myProfile?.handle || imchatSession?.user.username || '@creator'
              }
              currentUserAvatar={
                (isGuestSession
                  ? customAvatarsByUid['local_user'] || customAvatarsByUid['guest_profile']
                  : myProfile?.avatarUrl) || undefined
              }
              commentText={commentText}
              onChangeCommentText={setCommentText}
              onSubmitComment={handlePostComment}
              showWeedchatCheckbox
              commentAlsoWeedchat={commentAlsoWeedchat}
              onToggleWeedchatCheckbox={setCommentAlsoWeedchat}
              onBeforeInteract={requireGuestNameIfNeeded}
            />
          )}
        </div>
      </aside>
      )}

      {/* Mobile Bottom Navigation Bar matching screenshot (Home | Following | + | Search | Profile) */}
      {activeTab !== 'messages' && (
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-[#09090D]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 grid grid-cols-5 items-center px-2"
      >
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
            activeTab === 'home' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : 'text-slate-500 dark:text-white/55'
          }`}
        >
          <Home className={`w-5 h-5 ${activeTab === 'home' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : ''}`} />
          <span className="text-[10px] font-medium">Home</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('following')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
            activeTab === 'following' ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-white/55'
          }`}
        >
          <Users className={`w-5 h-5 ${activeTab === 'following' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : ''}`} />
          <span className="text-[10px] font-medium">Following</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('create')}
          aria-label="Create short video"
          className="flex items-center justify-center min-h-[44px]"
        >
          <span className="w-11 h-8 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-[#09090D] flex items-center justify-center shadow-md active:scale-95 transition-transform">
            <Plus className="w-5 h-5 stroke-[2.5]" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('search')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
            activeTab === 'search' ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-white/55'
          }`}
        >
          <Search className={`w-5 h-5 ${activeTab === 'search' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : ''}`} />
          <span className="text-[10px] font-medium">Search</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewedCreatorId(null);
            if (!isAuthenticated) {
              setForceGuestPrompt(false);
              setAuthInitialTab('login');
              setShowAuthModal(true);
              return;
            }
            setActiveTab('profile');
          }}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 ${
            activeTab === 'profile' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : 'text-slate-500 dark:text-white/55'
          }`}
        >
          <UserIcon className={`w-5 h-5 ${activeTab === 'profile' ? 'text-[#9B1FE8] dark:text-[#D946EF]' : ''}`} />
          <span className="text-[10px] font-medium">Profile</span>
        </button>
      </nav>
      )}

      {/* Mobile / Tablet Bottom Sheet for WeedChat & Comments */}
      {mobileSheetOpen && (
        <div className="xl:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end justify-center">
          <div className="w-full max-w-lg h-[78dvh] bg-white dark:bg-[#14141B] rounded-t-3xl border-t border-slate-200 dark:border-white/15 flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerTab('weedchat')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                    drawerTab === 'weedchat' ? 'bg-[#9B1FE8] text-white' : 'text-slate-600 dark:text-white/65'
                  }`}
                >
                  imchat.im
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isAuthenticated) {
                      setMobileSheetOpen(false);
                      setForceGuestPrompt(false);
                      setAuthInitialTab('login');
                      setShowAuthModal(true);
                      return;
                    }
                    setDrawerTab('comments');
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                    drawerTab === 'comments' ? 'bg-[#9B1FE8] text-white' : 'text-slate-600 dark:text-white/65'
                  }`}
                >
                  Comments ({activeComments.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close drawer"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-900 dark:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0">
              {drawerTab === 'weedchat' ? (
                <WeedchatBridge
                  config={weedchatConfig}
                  onSaveConfig={handleSaveWeedchatConfig}
                  activeVideo={activeVideo}
                  pendingShareVideo={pendingShareVideo}
                  onClearPendingShare={() => setPendingShareVideo(null)}
                  onJumpToVideo={handleJumpToVideo}
                  currentUserHandle={isGuestSession ? '' : myProfile?.handle || '@creator'}
                  currentUserName={
                    isGuestSession
                      ? guestName
                      : myProfile?.displayName || user?.displayName || 'Creator'
                  }
                  isGuest={isGuestSession}
                  onRecordShare={handleRecordWeedchatShare}
                  onOpenMessages={() => openMessagesPage()}
                />
              ) : (
                <CommentsPanel
                  videoId={activeVideo?.id || 'default'}
                  comments={activeComments}
                  currentUserName={
                    isGuestSession
                      ? guestName
                      : myProfile?.displayName || user?.displayName || imchatSession?.user.displayName || 'Creator'
                  }
                  currentUserHandle={
                    isGuestSession ? '' : myProfile?.handle || imchatSession?.user.username || '@creator'
                  }
                  currentUserAvatar={
                    (isGuestSession
                      ? customAvatarsByUid['local_user'] || customAvatarsByUid['guest_profile']
                      : myProfile?.avatarUrl) || undefined
                  }
                  commentText={commentText}
                  onChangeCommentText={setCommentText}
                  onSubmitComment={handlePostComment}
                  onBeforeInteract={requireGuestNameIfNeeded}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Embedded imchat Login & Sign-Up Modal */}
      {showAuthModal && (
        <GetStartedModal
          onSignInWithGoogle={handleSignInWithGoogle}
          onImchatAuthSuccess={handleImchatAuthSuccess}
          onContinueGuest={(enteredName) => {
            const cleaned = sanitizeGuestName(enteredName);
            if (!cleaned) return;
            setGuestName(cleaned);
            try {
              localStorage.setItem('imchat_reels_guest_name', cleaned);
            } catch {
              // ignore storage errors
            }
            setForceGuestPrompt(false);
            setGuestDismissed(true);
            setEntryGateDismissed(true);
            setShowAuthModal(false);
            showToast(`Welcome, ${cleaned}`);
          }}
          onClose={() => {
            setForceGuestPrompt(false);
            setShowAuthModal(false);
          }}
          onOpenMessages={() => openMessagesPage()}
          onCloseAfterSignup={() => {
            setEntryGateDismissed(true);
            setShowAuthModal(false);
          }}
          currentUserName={
            isAuthenticated
              ? localUserMeta.displayName ||
                myProfile?.displayName ||
                user?.displayName ||
                imchatSession?.user.displayName ||
                'User'
              : undefined
          }
          onContinueSignedIn={() => {
            setEntryGateDismissed(true);
            setShowAuthModal(false);
          }}
          initialGuestName={guestName}
          initialTab={authInitialTab}
          forceGuestNamePrompt={forceGuestPrompt}
          isSigningIn={isSigningIn}
          errorMessage={authError}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-16 lg:top-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-slate-900 dark:bg-[#1E1E28] border border-[#9B1FE8]/50 text-xs font-semibold text-white shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
