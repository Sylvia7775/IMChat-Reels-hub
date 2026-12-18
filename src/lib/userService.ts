import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError } from './firebase';
import { sanitizeMediaUrl } from './imchat';

export const ADMIN_EMAIL = 'MobilePhonesky987@gmail.com';
const DEFAULT_AVATAR = '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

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
 * Uploads a custom profile image (different from imchat's default/remote avatar)
 * through /api/uploads (with automatic server malware screening).
 */
export async function uploadProfileAvatarImage(file: File): Promise<string> {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const mimeType = allowedTypes.has(file.type) ? file.type : 'image/jpeg';
  if (file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Profile image must be between 1 byte and 10 MB.');
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.readAsDataURL(file);
  });

  const res = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: `avatar_${file.name}`,
      mimeType,
      base64,
    }),
  });
  const data = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Failed to upload profile image.');
  }
  return data.url;
}

/**
 * Fetches or atomically initializes the authenticated user's profile at
 * users/{uid} paired with usernames/{usernameLower} via writeBatch (getAfter).
 */
export async function getAuthenticatedUser(): Promise<AuthenticatedUserProfile> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before accessing user profile.');
  }

  const uid = user.uid;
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
    if (!data.usernameLower && user.emailVerified) {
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

    return {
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
  }

  if (!user.emailVerified) {
    throw new Error('Verified email required to create a Firestore user profile.');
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
    bio: 'Sharing short clips and live moments on imchat reels.',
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
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified account to publish to Firestore.');
  }

  const profile = await getAuthenticatedUser();
  const reelId = /^[a-zA-Z0-9_-]+$/.test(input.reelId)
    ? input.reelId
    : doc(collection(db, 'reels')).id;

  try {
    await setDoc(doc(db, 'reels', reelId), {
      reelId,
      userId: user.uid,
      username: profile.username,
      usernameLower: profile.usernameLower,
      authorName: (input.authorName || profile.displayName).slice(0, 60),
      authorAvatar: (input.authorAvatar || profile.profileImage).slice(0, 1000),
      title: input.title.slice(0, 160),
      videoUrl: input.videoUrl.slice(0, 1000),
      thumbnailUrl: (input.thumbnailUrl || input.videoUrl).slice(0, 1000),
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

  try {
    await setDoc(doc(db, 'reels', reelId), {
      reelId,
      userId: input.targetUserId,
      username: pair.username,
      usernameLower: pair.usernameLower,
      authorName: input.authorName.slice(0, 60) || pair.username,
      authorAvatar: sanitizeMediaUrl(input.authorAvatar) || DEFAULT_AVATAR,
      title: input.title.slice(0, 160) || 'Admin Uploaded Reel',
      videoUrl: input.videoUrl.slice(0, 1000),
      thumbnailUrl: (input.thumbnailUrl || input.videoUrl).slice(0, 1000),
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
