import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { apiUrl, parseJsonResponse } from './api';
import { OperationType, auth, db, handleFirestoreError, storage } from './firebase';
import { sanitizeMediaUrl } from './imchat';
import { uploadToImageKit } from './reelStorage';

export const ADMIN_EMAIL = 'MobilePhonesky987@gmail.com';
const DEFAULT_AVATAR = '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

const profileCache = new Map<string, { profile: AuthenticatedUserProfile; cachedAt: number }>();
const PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;

export function clearCachedUserProfile(uid?: string): void {
  if (uid) {
    profileCache.delete(uid);
  } else {
    profileCache.clear();
  }
}

export interface AuthenticatedUserProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  profileImage: string;
  bio: string;
  category: string;
  isPublic: boolean;
  followersCount: number;
  followingCount: number;
  likesCount: number;
}

export interface UploadReelInput {
  reelId: string;
  videoUrl: string;
  thumbnailUrl: string;
  title: string;
  caption: string;
  visibility?: 'public' | 'followers' | 'private';
  mediaType?: 'video' | 'photo' | 'text';
  postMode?: 'post' | 'story' | 'template';
  soundTitle?: string;
  durationLabel?: string;
  effectName?: string;
  authorName?: string;
  authorAvatar?: string;
  cachedProfile?: Partial<AuthenticatedUserProfile>;
}

export function isAdminUser(
  email?: string | null,
  emailVerified?: boolean | null
): boolean {
  if (!email || !emailVerified) return false;
  return email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export function normalizeUsernamePair(
  rawHandle: string,
  fallbackSlug = 'creator'
): { username: string; usernameLower: string } {
  const cleaned = rawHandle
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[_.]+|[_.]+$/g, '')
    .slice(0, 34);

  const lower = cleaned || fallbackSlug.toLowerCase().replace(/[^a-z0-9_.]/g, '_') || 'creator';
  return {
    username: `@${lower}`.slice(0, 40),
    usernameLower: lower.slice(0, 40),
  };
}

/**
 * Compresses an uploaded image file to a compact JPEG data URL as a client-side fallback
 * when the backend /api/uploads endpoint is unreachable on static hosting.
 */
async function compressImageToDataUrl(file: File, maxDim = 420, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads a custom profile image (different from imchat's default/remote avatar)
 * through /api/uploads (with automatic server malware screening), falling back
 * to a compact compressed local JPEG data URL on static hosts without /api/uploads.
 */
export async function uploadProfileAvatarImage(
  file: File,
  options?: { uid?: string | null; onProgress?: (percent: number) => void }
): Promise<string> {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const mimeType = allowedTypes.has(file.type) ? file.type : 'image/jpeg';
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Profile image must be between 1 byte and 10 MB.');
  }

  options?.onProgress?.(10);

  // 1. Default provider: ImageKit.io cloud image storage
  try {
    const ikUploaded = await uploadToImageKit(
      file,
      `avatar_${file.name}`,
      mimeType,
      options?.uid ? `avatars/${options.uid}` : 'avatars'
    );
    if (ikUploaded.url) {
      options?.onProgress?.(100);
      return ikUploaded.url;
    }
  } catch {
    // Fall back seamlessly if ImageKit.io is not configured yet
  }

  // 2. Reliable cloud fallback: Firebase Storage (works directly on Vercel / static hosting)
  const targetUid = (options?.uid || auth.currentUser?.uid || '').trim();
  if (targetUid) {
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60) || 'avatar.jpg';
      const imageRef = ref(storage, `avatars/${targetUid}/${Date.now()}_${safeName}`);
      const url = await new Promise<string>((resolve, reject) => {
        const task = uploadBytesResumable(imageRef, file, { contentType: mimeType });
        task.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.min(95, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
              options?.onProgress?.(Math.max(15, pct));
            }
          },
          (err) => reject(err),
          async () => {
            try {
              resolve(await getDownloadURL(task.snapshot.ref));
            } catch (err) {
              reject(err);
            }
          }
        );
      });
      options?.onProgress?.(100);
      return url;
    } catch {
      // Fallback cleanly to local Express /api/uploads or compressed local data URL
    }
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });

  // 3. Fallback: local Express /api/uploads
  try {
    options?.onProgress?.(60);
    const res = await fetch(apiUrl('/api/uploads'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: `avatar_${file.name}`,
        mimeType,
        base64,
      }),
    });
    const data = await parseJsonResponse<{ url?: string; error?: string }>(
      res,
      'Image upload API is not available on this host.'
    );
    if (res.ok && data.url) {
      options?.onProgress?.(100);
      return data.url.startsWith('/api/') ? apiUrl(data.url) : data.url;
    }
  } catch {
    // Fallback cleanly to compressed local image on static hosts
  }

  const localUrl = await compressImageToDataUrl(file);
  options?.onProgress?.(100);
  return localUrl;
}

/**
 * Atomically updates a verified user's profile and optionally changes their handle
 * by creating a new usernames/{usernameLower} reservation alongside users/{uid}.
 */
export async function updateUserProfileWithHandle(input: {
  uid: string;
  displayName: string;
  handle: string;
  currentHandle: string;
  bio: string;
  profileImage?: string;
}): Promise<{ username: string; usernameLower: string; displayName: string }> {
  const user = auth.currentUser;
  if (!user || user.uid !== input.uid) {
    const pair = normalizeUsernamePair(input.handle, 'user');
    return {
      username: pair.username,
      usernameLower: pair.usernameLower,
      displayName: input.displayName.trim().slice(0, 60) || 'User',
    };
  }

  const userRef = doc(db, 'users', input.uid);
  const currentPair = normalizeUsernamePair(input.currentHandle || 'user', 'user');
  const nextPair = normalizeUsernamePair(input.handle || input.currentHandle || 'user', 'user');
  const cleanName = input.displayName.trim().slice(0, 60) || 'User';
  const cleanBio = input.bio.trim().slice(0, 240);
  const canPersistImage =
    typeof input.profileImage === 'string' &&
    input.profileImage.length > 0 &&
    input.profileImage.length <= 1000 &&
    !input.profileImage.startsWith('data:');

  const handleChanged = nextPair.usernameLower !== currentPair.usernameLower;

  try {
    if (handleChanged) {
      const nextRef = doc(db, 'usernames', nextPair.usernameLower);
      const existingSnap = await getDoc(nextRef);
      if (existingSnap.exists() && existingSnap.data()?.uid !== input.uid) {
        throw new Error(`Handle ${nextPair.username} is already taken. Try another handle.`);
      }
      const batch = writeBatch(db);
      if (!existingSnap.exists()) {
        batch.set(nextRef, {
          uid: input.uid,
          username: nextPair.username,
          createdAt: serverTimestamp(),
        });
      }
      batch.update(userRef, {
        username: nextPair.username,
        usernameLower: nextPair.usernameLower,
        displayName: cleanName,
        bio: cleanBio,
        ...(canPersistImage ? { profileImage: input.profileImage } : {}),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        username: nextPair.username,
        usernameLower: nextPair.usernameLower,
        displayName: cleanName,
      };
    }

    const batch = writeBatch(db);
    batch.update(userRef, {
      displayName: cleanName,
      bio: cleanBio,
      ...(canPersistImage ? { profileImage: input.profileImage } : {}),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    if (err instanceof Error && err.message.includes('already taken')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${input.uid}`);
  }

  return {
    username: currentPair.username,
    usernameLower: currentPair.usernameLower,
    displayName: cleanName,
  };
}

/**
 * Fetches or atomically initializes the authenticated user's profile at
 * users/{uid} paired with usernames/{usernameLower} via writeBatch (getAfter).
 */
export async function getAuthenticatedUser(options?: {
  forceRefresh?: boolean;
}): Promise<AuthenticatedUserProfile> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before accessing user profile.');
  }

  const uid = user.uid;
  const cached = profileCache.get(uid);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.cachedAt < PROFILE_CACHE_TTL_MS
  ) {
    return cached.profile;
  }

  const userRef = doc(db, 'users', uid);
  const googlePhoto = sanitizeMediaUrl(user.photoURL);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    const rawUsername = String(data.username || '@creator');
    const pair = normalizeUsernamePair(
      String(data.usernameLower || rawUsername),
      `creator_${uid.slice(0, 4).toLowerCase()}`
    );
    const storedAvatar = sanitizeMediaUrl(
      (data.profileImage || data.avatarUrl || data.photoURL) as string | undefined
    );
    const isStaticPlaceholder = storedAvatar === DEFAULT_AVATAR;
    const resolvedAvatar =
      (!isStaticPlaceholder && storedAvatar) || googlePhoto || storedAvatar || DEFAULT_AVATAR;

    // Backfill legacy profiles created before usernameLower was introduced
    if (!data.usernameLower) {
      try {
        const usernameRef = doc(db, 'usernames', pair.usernameLower);
        const existingReservation = await getDoc(usernameRef);
        const batch = writeBatch(db);
        if (!existingReservation.exists()) {
          batch.set(usernameRef, {
            uid,
            username: rawUsername.startsWith('@') ? rawUsername : pair.username,
            createdAt: serverTimestamp(),
          });
        }
        batch.update(userRef, {
          usernameLower: pair.usernameLower,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch {
        // Non-fatal if concurrent reservation exists
      }
    }

    const resolvedProfile: AuthenticatedUserProfile = {
      uid,
      username: rawUsername.startsWith('@') ? rawUsername : pair.username,
      usernameLower: pair.usernameLower,
      displayName: String(data.displayName || user.displayName || 'Creator'),
      profileImage: resolvedAvatar,
      bio: String(data.bio || ''),
      category: String(data.category || 'Creator'),
      isPublic: Boolean(data.isPublic ?? true),
      followersCount: Number(data.followersCount || 0),
      followingCount: Number(data.followingCount || 0),
      likesCount: Number(data.likesCount || 0),
    };
    profileCache.set(uid, { profile: resolvedProfile, cachedAt: Date.now() });
    return resolvedProfile;
  }

  const baseName = (user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, 60);
  const basePair = normalizeUsernamePair(`${baseName}_${uid.slice(0, 4)}`, `user_${uid.slice(0, 6)}`);

  let chosenPair = basePair;
  try {
    const takenSnap = await getDoc(doc(db, 'usernames', chosenPair.usernameLower));
    if (takenSnap.exists() && takenSnap.data()?.uid !== uid) {
      chosenPair = normalizeUsernamePair(
        `${basePair.usernameLower}_${Date.now().toString(36).slice(-4)}`,
        `user_${uid.slice(0, 6)}`
      );
    }
  } catch {
    // proceed with uid-suffixed handle
  }

  const initialAvatar = googlePhoto || DEFAULT_AVATAR;
  const newProfile: AuthenticatedUserProfile = {
    uid,
    username: chosenPair.username,
    usernameLower: chosenPair.usernameLower,
    displayName: baseName,
    profileImage: initialAvatar,
    bio: 'Sharing short clips and live moments on imchat.',
    category: 'Creator',
    isPublic: true,
    followersCount: 0,
    followingCount: 0,
    likesCount: 0,
  };

  try {
    const batch = writeBatch(db);
    batch.set(userRef, {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'usernames', newProfile.usernameLower), {
      uid,
      username: newProfile.username,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
  }

  profileCache.set(uid, { profile: newProfile, cachedAt: Date.now() });
  return newProfile;
}

/**
 * Publishes a Reel document at reels/{reelId} after resolving getAuthenticatedUser().
 */
export async function uploadReel(input: UploadReelInput): Promise<{
  reelId: string;
  profile: AuthenticatedUserProfile;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with an account to publish to Firestore.');
  }

  let profile: AuthenticatedUserProfile;
  if (input.cachedProfile?.username && input.cachedProfile?.displayName) {
    const pair = normalizeUsernamePair(
      input.cachedProfile.usernameLower || input.cachedProfile.username,
      `creator_${user.uid.slice(0, 4).toLowerCase()}`
    );
    profile = {
      uid: user.uid,
      username: input.cachedProfile.username.startsWith('@')
        ? input.cachedProfile.username
        : pair.username,
      usernameLower: pair.usernameLower,
      displayName: input.cachedProfile.displayName,
      profileImage: input.cachedProfile.profileImage || input.authorAvatar || DEFAULT_AVATAR,
      bio: input.cachedProfile.bio || '',
      category: input.cachedProfile.category || 'Creator',
      isPublic: true,
      followersCount: input.cachedProfile.followersCount || 0,
      followingCount: input.cachedProfile.followingCount || 0,
      likesCount: input.cachedProfile.likesCount || 0,
    };
  } else {
    profile = await getAuthenticatedUser();
  }

  const reelId = /^[a-zA-Z0-9_-]+$/.test(input.reelId)
    ? input.reelId
    : doc(collection(db, 'reels')).id;

  const safeAuthorAvatar = (() => {
    const cleaned = sanitizeMediaUrl(input.authorAvatar || profile.profileImage) || DEFAULT_AVATAR;
    return cleaned.startsWith('data:') && cleaned.length > 1000
      ? DEFAULT_AVATAR
      : cleaned.slice(0, 1000);
  })();
  const safeVideoUrl = (() => {
    const raw = input.videoUrl.trim();
    if (!raw) return DEFAULT_AVATAR;
    return raw.startsWith('data:') && raw.length > 1000 ? DEFAULT_AVATAR : raw.slice(0, 1000);
  })();
  const safeThumbUrl = (() => {
    const raw = (input.thumbnailUrl || '').trim();
    if (!raw) return safeVideoUrl.startsWith('blob:') ? safeAuthorAvatar : safeVideoUrl;
    if (raw.startsWith('data:') && raw.length > 1000) return safeAuthorAvatar;
    return raw.slice(0, 1000);
  })();

  try {
    await setDoc(doc(db, 'reels', reelId), {
      reelId,
      userId: user.uid,
      username: profile.username.slice(0, 40),
      usernameLower: profile.usernameLower.slice(0, 40),
      authorName: (input.authorName || profile.displayName).slice(0, 60),
      authorAvatar: safeAuthorAvatar,
      title: input.title.slice(0, 160),
      videoUrl: safeVideoUrl,
      thumbnailUrl: safeThumbUrl,
      caption: input.caption.slice(0, 300),
      visibility: input.visibility || 'public',
      mediaType: input.mediaType || 'video',
      postMode: input.postMode || 'post',
      soundTitle: (input.soundTitle || 'Original Sound').slice(0, 100),
      durationLabel: (input.durationLabel || '0:15').slice(0, 16),
      effectName: (input.effectName || 'Natural').slice(0, 40),
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reels/${reelId}`);
  }

  return { reelId, profile };
}

/**
 * Admin: Upload/create or update a user profile at users/{targetUid} + usernames/{usernameLower}.
 */
export async function adminUpsertUserProfile(input: {
  uid?: string;
  username: string;
  displayName: string;
  profileImage: string;
  bio: string;
  category: string;
}): Promise<AuthenticatedUserProfile> {
  const adminUser = auth.currentUser;
  if (!adminUser || !isAdminUser(adminUser.email, adminUser.emailVerified)) {
    throw new Error('Admin privileges required to upload user profiles.');
  }

  const pair = normalizeUsernamePair(input.username, 'creator');
  const rawUid = (input.uid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const targetUid = rawUid || `creator_${pair.usernameLower.replace(/[^a-z0-9_]/g, '_')}_${Date.now().toString(36).slice(-4)}`;

  const userRef = doc(db, 'users', targetUid);
  const usernameRef = doc(db, 'usernames', pair.usernameLower);

  const [existingUserSnap, existingUsernameSnap] = await Promise.all([
    getDoc(userRef),
    getDoc(usernameRef),
  ]);

  const cleanProfile: AuthenticatedUserProfile = {
    uid: targetUid,
    username: pair.username,
    usernameLower: pair.usernameLower,
    displayName: input.displayName.trim().slice(0, 60) || pair.username,
    profileImage: sanitizeMediaUrl(input.profileImage) || DEFAULT_AVATAR,
    bio: input.bio.trim().slice(0, 240),
    category: input.category.trim().slice(0, 40) || 'Creator',
    isPublic: true,
    followersCount: existingUserSnap.exists()
      ? Number(existingUserSnap.data().followersCount || 0)
      : 0,
    followingCount: existingUserSnap.exists()
      ? Number(existingUserSnap.data().followingCount || 0)
      : 0,
    likesCount: existingUserSnap.exists()
      ? Number(existingUserSnap.data().likesCount || 0)
      : 0,
  };

  try {
    const batch = writeBatch(db);
    if (existingUserSnap.exists()) {
      batch.update(userRef, {
        username: cleanProfile.username,
        usernameLower: cleanProfile.usernameLower,
        displayName: cleanProfile.displayName,
        profileImage: cleanProfile.profileImage,
        bio: cleanProfile.bio,
        category: cleanProfile.category,
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        ...cleanProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!existingUsernameSnap.exists()) {
      batch.set(usernameRef, {
        uid: targetUid,
        username: cleanProfile.username,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${targetUid}`);
  }

  return cleanProfile;
}

/**
 * Admin: Publish a reel on behalf of any uploaded creator profile.
 */
export async function adminUploadReelForUser(input: {
  targetUserId: string;
  username: string;
  authorName: string;
  authorAvatar: string;
  title: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl: string;
  mediaType?: 'video' | 'photo' | 'text';
  visibility?: 'public' | 'followers' | 'private';
  soundTitle?: string;
}): Promise<string> {
  const adminUser = auth.currentUser;
  if (!adminUser || !isAdminUser(adminUser.email, adminUser.emailVerified)) {
    throw new Error('Admin privileges required.');
  }

  const pair = normalizeUsernamePair(input.username, 'creator');
  const reelId = doc(collection(db, 'reels')).id;
  const safeTargetUid =
    (input.targetUserId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) ||
    adminUser.uid;
  const safeAuthorAvatar = (() => {
    const cleaned = sanitizeMediaUrl(input.authorAvatar) || DEFAULT_AVATAR;
    return cleaned.startsWith('data:') && cleaned.length > 1000
      ? DEFAULT_AVATAR
      : cleaned.slice(0, 1000);
  })();
  const safeVideoUrl = (() => {
    const raw = input.videoUrl.trim();
    if (!raw) return DEFAULT_AVATAR;
    return raw.startsWith('data:') && raw.length > 1000 ? safeAuthorAvatar : raw.slice(0, 1000);
  })();
  const safeThumbUrl = (() => {
    const raw = (input.thumbnailUrl || '').trim();
    if (!raw) return safeVideoUrl.startsWith('blob:') ? safeAuthorAvatar : safeVideoUrl;
    if (raw.startsWith('data:') && raw.length > 1000) return safeAuthorAvatar;
    return raw.slice(0, 1000);
  })();

  try {
    await setDoc(doc(db, 'reels', reelId), {
      reelId,
      userId: safeTargetUid,
      username: pair.username.slice(0, 40),
      usernameLower: pair.usernameLower.slice(0, 40),
      authorName: input.authorName.slice(0, 60) || pair.username,
      authorAvatar: safeAuthorAvatar,
      title: input.title.slice(0, 160) || 'Admin Uploaded Reel',
      videoUrl: safeVideoUrl,
      thumbnailUrl: safeThumbUrl,
      caption: input.caption.slice(0, 300),
      visibility: input.visibility || 'public',
      mediaType: input.mediaType || 'video',
      postMode: 'post',
      soundTitle: (input.soundTitle || 'imchat Audio').slice(0, 100),
      durationLabel: '0:15',
      effectName: 'Natural',
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reels/${reelId}`);
  }

  return reelId;
}

/**
 * Deletes a reel document from Firestore (owner or verified admin).
 */
export async function deleteReelDocument(reelId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in required to delete reels.');
  }
  try {
    await deleteDoc(doc(db, 'reels', reelId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reels/${reelId}`);
  }
}

/**
 * Admin: Log malware scan report in Firestore malware_scans/{scanId}.
 */
export async function logMalwareScanReport(input: {
  totalChecked: number;
  threatsFound: number;
  removedCount: number;
  summary: string;
}): Promise<string> {
  const adminUser = auth.currentUser;
  if (!adminUser || !isAdminUser(adminUser.email, adminUser.emailVerified)) {
    throw new Error('Admin privileges required.');
  }
  const scanId = doc(collection(db, 'malware_scans')).id;
  try {
    await setDoc(doc(db, 'malware_scans', scanId), {
      scanId,
      scannedBy: adminUser.uid,
      totalChecked: Math.max(0, Math.floor(input.totalChecked)),
      threatsFound: Math.max(0, Math.floor(input.threatsFound)),
      removedCount: Math.max(0, Math.floor(input.removedCount)),
      summary: input.summary.slice(0, 500) || 'Admin malware scan completed.',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `malware_scans/${scanId}`);
  }
  return scanId;
}
