import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  FileWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sticker,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Video,
} from 'lucide-react';
import { CreatorItem, SHOWCASE_CREATORS, VideoItem } from '../data/showcase';
import { apiUrl, parseJsonResponse } from '../lib/api';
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
import { parseExternalMediaUrl } from '../lib/externalMedia';
import { db } from '../lib/firebase';
import { uploadReelAssets } from '../lib/reelStorage';
import {
  AppSticker,
  deleteAdminSticker,
  fetchAppStickers,
  uploadAdminSticker,
} from '../lib/stickers';
import {
  adminUploadReelForUser,
  adminUpsertUserProfile,
  deleteReelDocument,
  isAdminUser,
  logMalwareScanReport,
} from '../lib/userService';
import { MediaThumb } from './MediaThumb';

interface AdminUploadEntry {
  filename: string;
  url: string;
  bytes: number;
  updatedAt: string;
  status: 'clean' | 'suspicious' | 'malicious';
  reasons: string[];
  sha256: string;
}

interface MalwareScanFinding {
  targetId: string;
  targetType: 'upload' | 'reel';
  label: string;
  url: string;
  filename?: string;
  status: 'clean' | 'suspicious' | 'malicious';
  reasons: string[];
  bytes?: number;
  sha256?: string;
}

interface ScanAuditLog {
  id: string;
  totalChecked: number;
  threatsFound: number;
  removedCount: number;
  summary: string;
}

interface AdminPanelProps {
  currentUser: User | null;
  reels: VideoItem[];
  creators: CreatorItem[];
  appearanceColor: AppearanceColorId;
  onChangeAppearanceColor: (next: AppearanceColorId) => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onReelDeleted: (reelId: string, mediaUrl?: string) => void;
  onProfileUploaded: (creator: CreatorItem) => void;
  onReelCreated: (video: VideoItem) => void;
  onToast: (message: string) => void;
  initialSubTab?: 'videos' | 'upload-video' | 'profiles' | 'stickers' | 'appearance' | 'malware';
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentUser,
  reels,
  creators,
  appearanceColor,
  onChangeAppearanceColor,
  theme = 'dark',
  onToggleTheme,
  onReelDeleted,
  onProfileUploaded,
  onReelCreated,
  onToast,
  initialSubTab,
}) => {
  const [subTab, setSubTab] = useState<
    'videos' | 'upload-video' | 'profiles' | 'stickers' | 'appearance' | 'malware'
  >(initialSubTab || 'videos');

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [serverUploads, setServerUploads] = useState<AdminUploadEntry[]>([]);
  const [loadingUploads, setLoadingUploads] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Dedicated "Upload Video on Behalf of Content Creator" state
  const [behalfCreatorId, setBehalfCreatorId] = useState<string>(() => creators[0]?.uid || '');
  const [behalfVideoUrl, setBehalfVideoUrl] = useState('');
  const [behalfThumbUrl, setBehalfThumbUrl] = useState('');
  const [behalfTitle, setBehalfTitle] = useState('');
  const [behalfCaption, setBehalfCaption] = useState('');
  const [behalfSound, setBehalfSound] = useState('imchat Audio');
  const [behalfVisibility, setBehalfVisibility] = useState<'public' | 'followers' | 'private'>(
    'public'
  );
  const [behalfMediaType, setBehalfMediaType] = useState<'video' | 'photo'>('video');
  const [behalfUploading, setBehalfUploading] = useState(false);
  const [behalfPublishing, setBehalfPublishing] = useState(false);
  const [behalfStatusMsg, setBehalfStatusMsg] = useState<string | null>(null);

  // Profile upload form state
  const [targetUid, setTargetUid] = useState('');
  const [profUsername, setProfUsername] = useState('');
  const [profDisplayName, setProfDisplayName] = useState('');
  const [profCategory, setProfCategory] = useState('Creator');
  const [profBio, setProfBio] = useState('');
  const [profAvatarUrl, setProfAvatarUrl] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [attachVideoUrl, setAttachVideoUrl] = useState('');
  const [attachVideoTitle, setAttachVideoTitle] = useState('');
  const [attachVideoCaption, setAttachVideoCaption] = useState('');
  const [videoUploading, setVideoUploading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);

  // Malware scan state
  const [scanning, setScanning] = useState(false);
  const [removingThreats, setRemovingThreats] = useState(false);
  const [scanSummary, setScanSummary] = useState<{
    totalChecked: number;
    maliciousCount: number;
    suspiciousCount: number;
    cleanCount: number;
  } | null>(null);
  const [scanFindings, setScanFindings] = useState<MalwareScanFinding[]>([]);
  const [scanHistory, setScanHistory] = useState<ScanAuditLog[]>([]);

  const moderatedReels = reels.filter((r) => !r.isShowcase);

  const getAuthHeaders = useCallback(async () => {
    if (!currentUser) {
      throw new Error('Admin Firebase sign-in required.');
    }
    const token = await currentUser.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  }, [currentUser]);

  const loadAdminData = useCallback(async () => {
    if (!currentUser) return;
    setLoadingUploads(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/admin/media'), { headers });
      if (res.ok) {
        const data = await parseJsonResponse<{ uploads?: AdminUploadEntry[] }>(res);
        setServerUploads(Array.isArray(data.uploads) ? data.uploads : []);
      }

      const logSnap = await getDocs(
        query(collection(db, 'malware_scans'), orderBy('createdAt', 'desc'), limit(8))
      );
      setScanHistory(
        logSnap.docs.map((d) => {
          const v = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            totalChecked: Number(v.totalChecked || 0),
            threatsFound: Number(v.threatsFound || 0),
            removedCount: Number(v.removedCount || 0),
            summary: String(v.summary || ''),
          };
        })
      );
    } catch {
      // ignore transient errors
    } finally {
      setLoadingUploads(false);
    }
  }, [currentUser, getAuthHeaders]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!behalfCreatorId && creators.length > 0) {
      setBehalfCreatorId(creators[0].uid);
    }
  }, [behalfCreatorId, creators]);

  const handleBehalfMediaFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBehalfUploading(true);
    setBehalfStatusMsg(null);
    try {
      const isPhoto = file.type.startsWith('image/');
      const uploaded = await uploadReelAssets({
        uid: currentUser?.uid || behalfCreatorId || null,
        reelId: `admin_${Date.now()}`,
        mediaBlob: file,
        mimeType: file.type || (isPhoto ? 'image/jpeg' : 'video/mp4'),
      });
      setBehalfVideoUrl(uploaded.videoUrl);
      if (uploaded.thumbnailUrl && !(uploaded.thumbnailUrl.startsWith('data:') && uploaded.thumbnailUrl.length > 1000)) {
        setBehalfThumbUrl(uploaded.thumbnailUrl);
      } else {
        setBehalfThumbUrl('');
      }
      setBehalfMediaType(isPhoto ? 'photo' : 'video');
      if (!behalfTitle.trim()) {
        setBehalfTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 80));
      }
      if (uploaded.provider === 'client') {
        setBehalfStatusMsg(
          'Cloud upload storage is not configured on this host yet. Media loaded as a local preview — paste a direct https:// video URL for permanent playback across devices.'
        );
      }
      onToast(`${isPhoto ? 'Photo' : 'Video'} ready`);
      void loadAdminData();
    } catch (err) {
      setBehalfStatusMsg(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setBehalfUploading(false);
    }
  };

  const handlePublishBehalfVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCreator = creators.find((c) => c.uid === behalfCreatorId) || creators[0];
    if (!targetCreator) {
      setBehalfStatusMsg('Select a content creator first.');
      return;
    }
    if (!behalfVideoUrl.trim()) {
      setBehalfStatusMsg('Upload a video/photo file or paste a media URL first.');
      return;
    }
    setBehalfPublishing(true);
    setBehalfStatusMsg(null);
    try {
      const cleanTitle = behalfTitle.trim() || `${targetCreator.displayName} Reel`;
      const cleanCaption = behalfCaption.trim();
      const externalBehalf = parseExternalMediaUrl(behalfVideoUrl.trim());
      const normalizedVideoUrl = externalBehalf ? externalBehalf.playableUrl : behalfVideoUrl.trim();
      const cleanThumbCandidate =
        behalfThumbUrl.trim() || externalBehalf?.thumbnailUrl || normalizedVideoUrl;
      const cleanThumb =
        cleanThumbCandidate.startsWith('data:') && cleanThumbCandidate.length > 1000
          ? targetCreator.avatarUrl
          : cleanThumbCandidate.startsWith('blob:')
            ? targetCreator.avatarUrl
            : cleanThumbCandidate;
      const mediaType: 'video' | 'photo' =
        externalBehalf?.mediaType === 'video'
          ? 'video'
          : behalfMediaType === 'photo' ||
              /\.(jpg|jpeg|png|webp)(\?|$)/i.test(normalizedVideoUrl)
            ? 'photo'
            : 'video';

      const newReelId = await adminUploadReelForUser({
        targetUserId: targetCreator.uid,
        username: targetCreator.handle,
        authorName: targetCreator.displayName,
        authorAvatar: targetCreator.avatarUrl,
        title: cleanTitle,
        caption: cleanCaption,
        videoUrl: normalizedVideoUrl,
        thumbnailUrl: cleanThumb,
        mediaType,
        visibility: behalfVisibility,
        soundTitle: behalfSound.trim() || 'imchat Audio',
      });

      const createdVideo: VideoItem = {
        id: newReelId,
        authorId: targetCreator.uid,
        authorHandle: targetCreator.handle,
        authorName: targetCreator.displayName,
        authorAvatar: targetCreator.avatarUrl,
        title: cleanTitle,
        caption: cleanCaption,
        mediaUrl: normalizedVideoUrl,
        thumbnailUrl: cleanThumb,
        visibility: behalfVisibility,
        mediaType,
        postMode: 'post',
        soundTitle: behalfSound.trim() || 'imchat Audio',
        durationLabel: '0:15',
        effectName: 'Natural',
        isPublic: behalfVisibility === 'public',
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        category: targetCreator.category || 'Creator',
        isShowcase: false,
      };
      onReelCreated(createdVideo);

      const authHeaders = await getAuthHeaders();
      await fetch(apiUrl('/api/imchat/sync-media'), {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          uid: targetCreator.uid,
          username: targetCreator.handle,
          displayName: targetCreator.displayName,
          profileImage: targetCreator.avatarUrl,
          videos: [
            {
              id: newReelId,
              title: cleanTitle,
              caption: cleanCaption,
              videoUrl: normalizedVideoUrl,
              thumbnailUrl: cleanThumb,
              mediaType,
              durationLabel: '0:15',
              soundTitle: behalfSound.trim() || 'imchat Audio',
            },
          ],
        }),
      }).catch(() => {});

      setBehalfStatusMsg(
        `Published "${cleanTitle}" on behalf of ${targetCreator.displayName} (${targetCreator.handle}).`
      );
      setBehalfVideoUrl('');
      setBehalfThumbUrl('');
      setBehalfTitle('');
      setBehalfCaption('');
      onToast(`Published video for ${targetCreator.displayName}`);
    } catch (err) {
      setBehalfStatusMsg(
        err instanceof Error ? err.message : 'Failed to publish video for creator.'
      );
    } finally {
      setBehalfPublishing(false);
    }
  };

  const handleDeleteReel = async (video: VideoItem) => {
    setBusyId(video.id);
    try {
      await deleteReelDocument(video.id);
      if (video.mediaUrl.startsWith('/api/uploads/')) {
        const headers = await getAuthHeaders();
        await fetch(apiUrl('/api/admin/remove-infected'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ urls: [video.mediaUrl, video.thumbnailUrl || ''] }),
        }).catch(() => {});
      }
      onReelDeleted(video.id, video.mediaUrl);
      setServerUploads((prev) => prev.filter((u) => u.url !== video.mediaUrl));
      onToast(`Deleted reel "${video.title}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete reel.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteServerFile = async (filename: string, url: string) => {
    setBusyId(filename);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl(`/api/admin/uploads/${encodeURIComponent(filename)}`), {
        method: 'DELETE',
        headers,
      });
      if (!res.ok) {
        const data = await parseJsonResponse<{ error?: string }>(
          res,
          'Admin upload server is not available on this host.'
        );
        throw new Error(data.error || 'Could not delete uploaded file.');
      }
      setServerUploads((prev) => prev.filter((u) => u.filename !== filename));

      // Also clean up any Firestore reels pointing to this deleted file
      const matchingReels = moderatedReels.filter(
        (r) => r.mediaUrl === url || r.thumbnailUrl === url
      );
      for (const match of matchingReels) {
        await deleteReelDocument(match.id);
        onReelDeleted(match.id, url);
      }
      onToast(`Deleted file ${filename}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAvatarFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarUploading(true);
    setProfileStatusMsg(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read avatar file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch(apiUrl('/api/uploads'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: `avatar_${file.name}`,
          mimeType: file.type || 'image/jpeg',
          base64,
        }),
      });
      const data = await parseJsonResponse<{ url?: string; error?: string }>(
        res,
        'Image upload server is not available on this host. Paste an image URL instead.'
      );
      if (!res.ok || !data.url) throw new Error(data.error || 'Avatar upload failed.');
      setProfAvatarUrl(data.url.startsWith('/api/') ? apiUrl(data.url) : data.url);
      onToast('Avatar uploaded');
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleAdminVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoUploading(true);
    setProfileStatusMsg(null);
    try {
      const uploaded = await uploadReelAssets({
        uid: currentUser?.uid || null,
        reelId: `admin_${Date.now()}`,
        mediaBlob: file,
        mimeType: file.type || 'video/mp4',
      });
      setAttachVideoUrl(uploaded.videoUrl);
      if (!attachVideoTitle.trim()) {
        setAttachVideoTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 60));
      }
      onToast('Media uploaded cleanly');
      void loadAdminData();
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setVideoUploading(false);
    }
  };

  const handleUploadUserProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profUsername.trim() || !profDisplayName.trim()) {
      setProfileStatusMsg('Enter both a @username handle and display name.');
      return;
    }
    setSavingProfile(true);
    setProfileStatusMsg(null);
    try {
      const saved = await adminUpsertUserProfile({
        uid: targetUid.trim() || undefined,
        username: profUsername.trim(),
        displayName: profDisplayName.trim(),
        profileImage: profAvatarUrl.trim(),
        bio: profBio.trim() || 'Featured creator on imchat.',
        category: profCategory.trim() || 'Creator',
      });

      const createdCreator: CreatorItem = {
        uid: saved.uid,
        handle: saved.username,
        displayName: saved.displayName,
        category: saved.category,
        bio: saved.bio,
        avatarUrl: saved.profileImage,
        coverUrl: saved.profileImage,
        followersCount: saved.followersCount,
        followingCount: saved.followingCount,
        likesCount: saved.likesCount,
      };
      onProfileUploaded(createdCreator);

      const syncedVideos: Array<{
        id: string;
        title: string;
        caption: string;
        videoUrl: string;
        thumbnailUrl: string;
        mediaType: 'video' | 'photo';
        durationLabel: string;
        soundTitle: string;
      }> = [];

      if (attachVideoUrl.trim()) {
        const reelTitle = attachVideoTitle.trim() || `${saved.displayName} Reel`;
        const newReelId = await adminUploadReelForUser({
          targetUserId: saved.uid,
          username: saved.username,
          authorName: saved.displayName,
          authorAvatar: saved.profileImage,
          title: reelTitle,
          caption: attachVideoCaption.trim(),
          videoUrl: attachVideoUrl.trim(),
          thumbnailUrl: attachVideoUrl.trim(),
          mediaType: attachVideoUrl.match(/\.(jpg|jpeg|png|webp)(\?|$)/i) ? 'photo' : 'video',
        });

        const newVideo: VideoItem = {
          id: newReelId,
          authorId: saved.uid,
          authorHandle: saved.username,
          authorName: saved.displayName,
          authorAvatar: saved.profileImage,
          title: reelTitle,
          caption: attachVideoCaption.trim(),
          mediaUrl: attachVideoUrl.trim(),
          thumbnailUrl: attachVideoUrl.trim(),
          visibility: 'public',
          mediaType: attachVideoUrl.match(/\.(jpg|jpeg|png|webp)(\?|$)/i) ? 'photo' : 'video',
          postMode: 'post',
          soundTitle: 'imchat Audio',
          durationLabel: '0:15',
          effectName: 'Natural',
          isPublic: true,
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          category: saved.category,
          isShowcase: false,
        };
        onReelCreated(newVideo);
        syncedVideos.push({
          id: newReelId,
          title: reelTitle,
          caption: attachVideoCaption.trim(),
          videoUrl: attachVideoUrl.trim(),
          thumbnailUrl: attachVideoUrl.trim(),
          mediaType: newVideo.mediaType === 'photo' ? 'photo' : 'video',
          durationLabel: '0:15',
          soundTitle: 'imchat Audio',
        });
      }

      const syncHeaders = await getAuthHeaders();
      await fetch(apiUrl('/api/imchat/sync-media'), {
        method: 'POST',
        headers: syncHeaders,
        body: JSON.stringify({
          uid: saved.uid,
          username: saved.username,
          displayName: saved.displayName,
          profileImage: saved.profileImage,
          videos: syncedVideos,
        }),
      }).catch(() => {});

      setProfileStatusMsg(
        `Saved profile ${saved.username} (${saved.uid})${
          syncedVideos.length > 0 ? ' with attached reel.' : '.'
        }`
      );
      setTargetUid('');
      setProfUsername('');
      setProfDisplayName('');
      setProfBio('');
      setProfAvatarUrl('');
      setAttachVideoUrl('');
      setAttachVideoTitle('');
      setAttachVideoCaption('');
      onToast(`Uploaded profile ${saved.username}`);
    } catch (err) {
      setProfileStatusMsg(err instanceof Error ? err.message : 'Could not upload profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSyncShowcaseCreators = async () => {
    setSavingProfile(true);
    setProfileStatusMsg(null);
    let synced = 0;
    try {
      for (const c of SHOWCASE_CREATORS) {
        const saved = await adminUpsertUserProfile({
          uid: c.uid,
          username: c.handle,
          displayName: c.displayName,
          profileImage: c.avatarUrl,
          bio: c.bio,
          category: c.category,
        });
        onProfileUploaded({
          uid: saved.uid,
          handle: saved.username,
          displayName: saved.displayName,
          category: saved.category,
          bio: saved.bio,
          avatarUrl: saved.profileImage,
          coverUrl: saved.profileImage,
          followersCount: saved.followersCount,
          followingCount: saved.followingCount,
          likesCount: saved.likesCount,
        });
        synced += 1;
      }
      setProfileStatusMsg(`Registered ${synced} creators as live public profiles.`);
      onToast(`Registered ${synced} live creator profiles`);
    } catch (err) {
      setProfileStatusMsg(
        err instanceof Error ? err.message : 'Could not register all creators.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRunMalwareScan = async () => {
    setScanning(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(apiUrl('/api/admin/malware-scan'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          reels: moderatedReels.map((r) => ({
            id: r.id,
            title: r.title,
            authorHandle: r.authorHandle,
            videoUrl: r.mediaUrl,
            thumbnailUrl: r.thumbnailUrl || '',
          })),
        }),
      });
      const data = await parseJsonResponse<{
        summary?: {
          totalChecked: number;
          maliciousCount: number;
          suspiciousCount: number;
          cleanCount: number;
        };
        findings?: MalwareScanFinding[];
        error?: string;
      }>(
        res,
        'The malware scan service is temporarily unavailable. Please try again later.'
      );
      if (!res.ok || !data.summary) {
        throw new Error(data.error || 'Malware scan failed.');
      }
      setScanSummary(data.summary);
      setScanFindings(Array.isArray(data.findings) ? data.findings : []);

      const threats = data.summary.maliciousCount + data.summary.suspiciousCount;
      await logMalwareScanReport({
        totalChecked: data.summary.totalChecked,
        threatsFound: threats,
        removedCount: 0,
        summary: `Scanned ${data.summary.totalChecked} media items: ${data.summary.maliciousCount} malicious, ${data.summary.suspiciousCount} suspicious, ${data.summary.cleanCount} clean.`,
      });
      void loadAdminData();
      onToast(
        threats > 0
          ? `Found ${threats} flagged media item(s)`
          : `All ${data.summary.totalChecked} media items are clean`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Malware scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleRemoveFinding = async (finding: MalwareScanFinding) => {
    setBusyId(finding.targetId);
    try {
      const headers = await getAuthHeaders();
      if (finding.filename || finding.url.startsWith('/api/uploads/')) {
        await fetch(apiUrl('/api/admin/remove-infected'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            filenames: finding.filename ? [finding.filename] : [],
            urls: [finding.url],
          }),
        }).catch(() => {});
      }
      if (finding.targetType === 'reel') {
        await deleteReelDocument(finding.targetId);
        onReelDeleted(finding.targetId, finding.url);
      } else {
        const linkedReels = moderatedReels.filter(
          (r) => r.mediaUrl === finding.url || r.thumbnailUrl === finding.url
        );
        for (const r of linkedReels) {
          await deleteReelDocument(r.id);
          onReelDeleted(r.id, finding.url);
        }
      }
      setScanFindings((prev) => prev.filter((f) => f.targetId !== finding.targetId));
      setServerUploads((prev) => prev.filter((u) => u.filename !== finding.filename));
      onToast(`Removed flagged item: ${finding.label}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove flagged item.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurgeAllThreats = async () => {
    const threats = scanFindings.filter((f) => f.status !== 'clean');
    if (threats.length === 0) return;
    setRemovingThreats(true);
    try {
      const headers = await getAuthHeaders();
      const filenames = threats.map((t) => t.filename).filter((x): x is string => Boolean(x));
      const urls = threats.map((t) => t.url).filter(Boolean);
      await fetch(apiUrl('/api/admin/remove-infected'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ filenames, urls }),
      }).catch(() => {});

      let removed = 0;
      for (const threat of threats) {
        if (threat.targetType === 'reel') {
          await deleteReelDocument(threat.targetId);
          onReelDeleted(threat.targetId, threat.url);
          removed += 1;
        } else {
          removed += 1;
        }
      }

      await logMalwareScanReport({
        totalChecked: scanSummary?.totalChecked || threats.length,
        threatsFound: threats.length,
        removedCount: removed,
        summary: `Quarantined and removed ${removed} infected/suspicious media items.`,
      });

      setScanFindings((prev) => prev.filter((f) => f.status === 'clean'));
      if (scanSummary) {
        setScanSummary({
          ...scanSummary,
          maliciousCount: 0,
          suspiciousCount: 0,
        });
      }
      void loadAdminData();
      onToast(`Removed ${removed} threat(s) cleanly`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Threat purge failed.');
    } finally {
      setRemovingThreats(false);
    }
  };

  // Strict admin-only access guard: never render Admin Panel for non-admin users
  if (!isAdminUser(currentUser?.email, currentUser?.emailVerified)) {
    return null;
  }

  const threatFindings = scanFindings.filter((f) => f.status !== 'clean');
  const activeColorOption = getAppearanceColor(appearanceColor);
  const selectedBehalfCreator = creators.find((c) => c.uid === behalfCreatorId) || creators[0];

  return (
    <div className="w-full max-w-5xl mx-auto px-4 pt-6 pb-24 lg:pb-10 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 shadow-sm dark:shadow-none">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#9B1FE8]/15 dark:bg-[#9B1FE8]/20 border border-[#9B1FE8]/30 dark:border-[#9B1FE8]/40 text-[#9B1FE8] dark:text-[#D946EF] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">Media Admin Panel</h1>
            <p className="text-xs text-slate-600 dark:text-white/60">
              Admin only · {currentUser?.email}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAdminData()}
          disabled={loadingUploads}
          className="px-4 py-2 rounded-full bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingUploads ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Sub-navigation tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-2xl p-1.5">
        <button
          type="button"
          onClick={() => setSubTab('videos')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'videos'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Video className="w-4 h-4 shrink-0" />
          <span className="truncate">Videos ({moderatedReels.length + serverUploads.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('upload-video')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'upload-video'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span className="truncate">Upload</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('profiles')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'profiles'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span className="truncate">Profiles</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('stickers')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'stickers'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Sticker className="w-4 h-4 shrink-0" />
          <span className="truncate">Stickers</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('appearance')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'appearance'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Sun className="w-4 h-4 shrink-0" />
          <span className="truncate">Appearance</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('malware')}
          className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            subTab === 'malware'
              ? 'bg-[#9B1FE8] text-white'
              : 'text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">Malware</span>
        </button>
      </div>

      {/* Tab 1: Video & Upload Moderation */}
      {subTab === 'videos' && (
        <div className="space-y-6">
          <section className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Published Firestore Reels ({moderatedReels.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-white/50">Click Delete to remove video &amp; media</span>
            </div>

            {moderatedReels.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-white/50 py-6 text-center">
                No user-uploaded reels in Firestore yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/8">
                {moderatedReels.map((vid) => (
                  <div
                    key={vid.id}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-16 rounded-xl overflow-hidden bg-black shrink-0 border border-slate-200 dark:border-white/10">
                        <MediaThumb
                          src={vid.thumbnailUrl || vid.mediaUrl}
                          alt={vid.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{vid.title}</p>
                        <p className="text-xs text-slate-600 dark:text-white/60 truncate">
                          {vid.authorHandle} · {vid.visibility || 'public'} · {vid.mediaType}
                        </p>
                        <p className="text-[11px] text-slate-400 dark:text-white/40 truncate max-w-md">
                          {vid.mediaUrl}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === vid.id}
                      onClick={() => void handleDeleteReel(vid)}
                      className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{busyId === vid.id ? 'Deleting...' : 'Delete Video'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Server Upload Files ({serverUploads.length})
            </h2>
            {serverUploads.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-white/50 py-4 text-center">
                No files stored in local server uploads.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/8">
                {serverUploads.map((file) => (
                  <div
                    key={file.filename}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {file.filename}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            file.status === 'clean'
                              ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {file.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-white/45">
                        {(file.bytes / 1024).toFixed(1)} KB · SHA-256: {file.sha256.slice(0, 14)}...
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === file.filename}
                      onClick={() => void handleDeleteServerFile(file.filename, file.url)}
                      className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete File</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Tab 2: Upload User Profiles */}
      {subTab === 'profiles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleUploadUserProfile}
            className="lg:col-span-7 bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-6 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Upload User Profile &amp; Media
              </h2>
              <p className="text-xs text-slate-600 dark:text-white/60">
                Create or update a creator profile in Firestore (`users` + `usernames`) and optionally attach a reel.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="adm-uid" className="block text-xs text-slate-700 dark:text-white/70 mb-1">
                  Target UID (optional)
                </label>
                <input
                  id="adm-uid"
                  type="text"
                  value={targetUid}
                  onChange={(e) => setTargetUid(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
              <div>
                <label htmlFor="adm-username" className="block text-xs text-slate-700 dark:text-white/70 mb-1">
                  Username Handle
                </label>
                <input
                  id="adm-username"
                  type="text"
                  required
                  value={profUsername}
                  onChange={(e) => setProfUsername(e.target.value)}
                  placeholder="@creator_name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="adm-name" className="block text-xs text-slate-700 dark:text-white/70 mb-1">
                  Display Name
                </label>
                <input
                  id="adm-name"
                  type="text"
                  required
                  value={profDisplayName}
                  onChange={(e) => setProfDisplayName(e.target.value)}
                  placeholder="Chloe Kelly"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
              <div>
                <label htmlFor="adm-cat" className="block text-xs text-slate-700 dark:text-white/70 mb-1">
                  Category
                </label>
                <input
                  id="adm-cat"
                  type="text"
                  value={profCategory}
                  onChange={(e) => setProfCategory(e.target.value)}
                  placeholder="Creator / Music"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="adm-avatar" className="block text-xs text-slate-700 dark:text-white/70">
                Profile Avatar URL or Upload Image
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="adm-avatar"
                  type="text"
                  value={profAvatarUrl}
                  onChange={(e) => setProfAvatarUrl(e.target.value)}
                  placeholder="https://www.imchat.im/avatars/..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
                <label className="px-3.5 py-2.5 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{avatarUploading ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="adm-bio" className="block text-xs text-slate-700 dark:text-white/70 mb-1">
                Bio
              </label>
              <textarea
                id="adm-bio"
                rows={2}
                maxLength={240}
                value={profBio}
                onChange={(e) => setProfBio(e.target.value)}
                placeholder="Creator bio synced from imchat..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8] resize-none"
              />
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-3">
              <p className="text-xs font-semibold text-slate-800 dark:text-white/85">
                Optional: Attach Reel Video to this Profile
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={attachVideoUrl}
                  onChange={(e) => setAttachVideoUrl(e.target.value)}
                  placeholder="https://.../video.mp4 or upload file"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
                <label className="px-3.5 py-2.5 rounded-xl bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                  <Video className="w-3.5 h-3.5" />
                  <span>{videoUploading ? 'Uploading...' : 'Upload Video'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
                    onChange={handleAdminVideoFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              {attachVideoUrl && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={attachVideoTitle}
                    onChange={(e) => setAttachVideoTitle(e.target.value)}
                    placeholder="Reel title"
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                  <input
                    type="text"
                    value={attachVideoCaption}
                    onChange={(e) => setAttachVideoCaption(e.target.value)}
                    placeholder="Reel caption"
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
              )}
            </div>

            {profileStatusMsg && (
              <p className="text-xs text-[#7C3AED] dark:text-[#E9A8FF] bg-[#9B1FE8]/10 dark:bg-[#9B1FE8]/15 border border-[#9B1FE8]/25 dark:border-[#9B1FE8]/35 rounded-xl px-3.5 py-2">
                {profileStatusMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingProfile || avatarUploading || videoUploading}
              className="w-full py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold disabled:opacity-60 transition-colors"
            >
              {savingProfile ? 'Uploading Profile...' : 'Upload User Profile'}
            </button>
          </form>

          <div className="lg:col-span-5 bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Active Creators ({creators.length})
              </h3>
              <button
                type="button"
                disabled={savingProfile}
                onClick={handleSyncShowcaseCreators}
                className="px-3 py-1.5 rounded-full bg-[#9B1FE8]/15 hover:bg-[#9B1FE8]/25 text-[#7C3AED] dark:text-[#E9A8FF] text-[11px] font-semibold whitespace-nowrap disabled:opacity-60 transition-colors cursor-pointer"
              >
                {savingProfile ? 'Publishing...' : 'Publish All'}
              </button>
            </div>
            <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-200 dark:divide-white/8 no-scrollbar">
              {creators.map((c) => (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() => {
                    setTargetUid(c.uid);
                    setProfUsername(c.handle);
                    setProfDisplayName(c.displayName);
                    setProfCategory(c.category);
                    setProfBio(c.bio);
                    setProfAvatarUrl(c.avatarUrl);
                  }}
                  className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-slate-200/50 dark:hover:bg-white/[0.03] px-2 rounded-xl transition-colors"
                >
                  <MediaThumb
                    src={c.avatarUrl}
                    alt={c.displayName}
                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-white/15"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{c.displayName}</p>
                    <p className="text-[11px] text-slate-500 dark:text-white/55 truncate">
                      {c.handle} · {c.uid}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Malware Scan & Removal */}
      {subTab === 'malware' && (
        <div className="space-y-5">
          <div className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Media Malware Scanner &amp; Removal
              </h2>
              <p className="text-xs text-slate-600 dark:text-white/60">
                Scans uploaded server media and reel URLs for executable headers (PE/ELF/Mach-O/APK), EICAR signatures, embedded scripts, and unsafe URIs.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {threatFindings.length > 0 && (
                <button
                  type="button"
                  disabled={removingThreats}
                  onClick={() => void handlePurgeAllThreats()}
                  className="px-4 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {removingThreats
                      ? 'Removing...'
                      : `Remove All Threats (${threatFindings.length})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleRunMalwareScan()}
                className="px-5 py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{scanning ? 'Scanning Media...' : 'Run Malware Scan'}</span>
              </button>
            </div>
          </div>

          {scanSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-2xl p-4">
                <p className="text-xs text-slate-500 dark:text-white/55">Total Scanned</p>
                <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                  {scanSummary.totalChecked}
                </p>
              </div>
              <div className="bg-emerald-50 dark:bg-[#14141B] border border-emerald-200 dark:border-emerald-500/25 rounded-2xl p-4">
                <p className="text-xs text-emerald-700 dark:text-emerald-300/80">Clean</p>
                <p className="font-display text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
                  {scanSummary.cleanCount}
                </p>
              </div>
              <div className="bg-amber-50 dark:bg-[#14141B] border border-amber-200 dark:border-amber-500/25 rounded-2xl p-4">
                <p className="text-xs text-amber-700 dark:text-amber-300/80">Suspicious</p>
                <p className="font-display text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums mt-1">
                  {scanSummary.suspiciousCount}
                </p>
              </div>
              <div className="bg-red-50 dark:bg-[#14141B] border border-red-200 dark:border-red-500/30 rounded-2xl p-4">
                <p className="text-xs text-red-700 dark:text-red-300/80">Malicious</p>
                <p className="font-display text-2xl font-bold text-red-700 dark:text-red-300 tabular-nums mt-1">
                  {scanSummary.maliciousCount}
                </p>
              </div>
            </div>
          )}

          {scanFindings.length > 0 && (
            <div className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Scan Findings</h3>
              <div className="divide-y divide-slate-200 dark:divide-white/8">
                {scanFindings.map((finding) => (
                  <div
                    key={`${finding.targetType}_${finding.targetId}`}
                    className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {finding.status === 'clean' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : finding.status === 'suspicious' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <FileWarning className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          [{finding.targetType.toUpperCase()}] {finding.label}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-white/45 truncate">{finding.url}</p>
                        {finding.reasons.length > 0 && (
                          <p className="text-xs text-red-600 dark:text-red-300">
                            {finding.reasons.join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    {finding.status !== 'clean' && (
                      <button
                        type="button"
                        disabled={busyId === finding.targetId}
                        onClick={() => void handleRemoveFinding(finding)}
                        className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-500/20 hover:bg-red-100 dark:hover:bg-red-500/30 border border-red-200 dark:border-red-500/35 text-red-700 dark:text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Malware</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {scanHistory.length > 0 && (
            <div className="bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Recent Audit Logs</h3>
              <div className="space-y-2">
                {scanHistory.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/8 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-slate-700 dark:text-white/85">{log.summary}</span>
                    <span className="text-[11px] text-slate-500 dark:text-white/45 shrink-0">
                      Removed: {log.removedCount}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab: Upload Video on Behalf of Content Creator */}
      {subTab === 'upload-video' && (
        <div className="max-w-2xl mx-auto bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Upload Video on Behalf of Content Creator
            </h2>
            <p className="text-xs text-slate-600 dark:text-white/60">
              Select a content creator below and publish a video or photo reel directly to their profile and feed.
            </p>
          </div>

          <form onSubmit={handlePublishBehalfVideo} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="behalf-creator" className="block text-xs font-semibold text-slate-700 dark:text-white/80">
                Content Creator
              </label>
              <select
                id="behalf-creator"
                value={behalfCreatorId}
                onChange={(e) => setBehalfCreatorId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#9B1FE8]"
              >
                {creators.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.displayName} ({c.handle})
                  </option>
                ))}
              </select>

              {selectedBehalfCreator && (
                <div className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 p-3">
                  <MediaThumb
                    src={selectedBehalfCreator.avatarUrl}
                    alt={selectedBehalfCreator.displayName}
                    className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-white/15"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {selectedBehalfCreator.displayName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-white/55 truncate">
                      {selectedBehalfCreator.handle} · {selectedBehalfCreator.category}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label htmlFor="behalf-media-url" className="block text-xs font-semibold text-slate-700 dark:text-white/80">
                  Video / Photo File or URL
                </label>
                {(() => {
                  const detected = parseExternalMediaUrl(behalfVideoUrl);
                  return detected ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#9B1FE8]/15 text-[#9B1FE8] dark:text-[#D946EF] text-[10px] font-semibold">
                      {detected.label} detected
                    </span>
                  ) : null;
                })()}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="behalf-media-url"
                  type="text"
                  value={behalfVideoUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBehalfVideoUrl(val);
                    const ext = parseExternalMediaUrl(val);
                    if (ext) {
                      setBehalfMediaType(ext.mediaType);
                      if (ext.thumbnailUrl && !behalfThumbUrl.trim()) {
                        setBehalfThumbUrl(ext.thumbnailUrl);
                      }
                    }
                  }}
                  placeholder="YouTube Shorts, Google Drive, Dropbox, MP4 URL, or upload"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
                <label className="px-4 py-2.5 rounded-xl bg-[#9B1FE8] hover:bg-[#AD38F5] text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{behalfUploading ? 'Uploading...' : 'Choose File'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
                    onChange={handleBehalfMediaFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-white/50">
                Supports YouTube Shorts, Google Drive (&ldquo;Anyone with the link&rdquo;), Dropbox share links, and direct MP4/image URLs.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="behalf-title" className="block text-xs font-semibold text-slate-700 dark:text-white/80 mb-1">
                  Video Title
                </label>
                <input
                  id="behalf-title"
                  type="text"
                  required
                  maxLength={160}
                  value={behalfTitle}
                  onChange={(e) => setBehalfTitle(e.target.value)}
                  placeholder="Enter reel title"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
              <div>
                <label htmlFor="behalf-sound" className="block text-xs font-semibold text-slate-700 dark:text-white/80 mb-1">
                  Sound Title
                </label>
                <input
                  id="behalf-sound"
                  type="text"
                  maxLength={100}
                  value={behalfSound}
                  onChange={(e) => setBehalfSound(e.target.value)}
                  placeholder="Original Sound"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="behalf-caption" className="block text-xs font-semibold text-slate-700 dark:text-white/80 mb-1">
                Caption
              </label>
              <textarea
                id="behalf-caption"
                rows={2}
                maxLength={300}
                value={behalfCaption}
                onChange={(e) => setBehalfCaption(e.target.value)}
                placeholder="Write a caption for the creator's video..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8] resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="behalf-thumb" className="block text-xs font-semibold text-slate-700 dark:text-white/80 mb-1">
                  Thumbnail URL (optional)
                </label>
                <input
                  id="behalf-thumb"
                  type="text"
                  value={behalfThumbUrl}
                  onChange={(e) => setBehalfThumbUrl(e.target.value)}
                  placeholder="Defaults to media URL"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>
              <div>
                <label htmlFor="behalf-vis" className="block text-xs font-semibold text-slate-700 dark:text-white/80 mb-1">
                  Visibility
                </label>
                <select
                  id="behalf-vis"
                  value={behalfVisibility}
                  onChange={(e) =>
                    setBehalfVisibility(e.target.value as 'public' | 'followers' | 'private')
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#9B1FE8]"
                >
                  <option value="public">Public</option>
                  <option value="followers">Followers</option>
                  <option value="private">Private</option>
                </select>
              </div>
            </div>

            {behalfStatusMsg && (
              <p className="text-xs text-[#7C3AED] dark:text-[#E9A8FF] bg-[#9B1FE8]/10 dark:bg-[#9B1FE8]/15 border border-[#9B1FE8]/25 dark:border-[#9B1FE8]/35 rounded-xl px-3.5 py-2">
                {behalfStatusMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={behalfPublishing || behalfUploading}
              className="w-full py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold disabled:opacity-60 transition-colors"
            >
              {behalfPublishing
                ? 'Publishing Video...'
                : `Publish Video for ${selectedBehalfCreator?.displayName || 'Creator'}`}
            </button>
          </form>
        </div>
      )}

      {/* Tab: App Appearance Color (Admin Panel ONLY — matches screenshot) */}
      {subTab === 'appearance' && (
        <div className="max-w-xl mx-auto space-y-4">
          <div className="bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-[28px] p-5 shadow-sm dark:shadow-none space-y-5">
            {/* App Appearance Row */}
            <button
              type="button"
              onClick={() => onToggleTheme?.()}
              className="w-full flex items-center justify-between gap-3 text-left"
            >
              <div className="flex items-center gap-3.5">
                <span className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-white/10 text-indigo-500 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Sun className="w-5 h-5" />
                </span>
                <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                  App Appearance
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 dark:text-white/60">
                <span>{theme === 'light' ? 'Light Mode' : 'Dark Mode'}</span>
                <ChevronRight className="w-4 h-4" />
              </span>
            </button>

            {/* Inner Rounded App Appearance Color Swatch Card */}
            <div className="rounded-3xl bg-slate-50/90 dark:bg-[#0E0E14] border border-slate-200/80 dark:border-white/10 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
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

              <div className="grid grid-cols-4 gap-3 sm:gap-4">
                {APPEARANCE_COLORS.map((swatch) => {
                  const isActive = swatch.id === appearanceColor;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => {
                        onChangeAppearanceColor(swatch.id);
                        onToast(`Appearance color set to ${swatch.badgeLabel}`);
                      }}
                      className="flex flex-col items-center gap-2 group focus:outline-none"
                    >
                      <span
                        className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                          isActive
                            ? 'ring-2 ring-offset-2 ring-offset-slate-50 dark:ring-offset-[#0E0E14] ring-[#8B2CF5] shadow-lg'
                            : 'shadow-xs'
                        }`}
                        style={{ background: swatch.swatchStyle }}
                      >
                        {isActive && (
                          <span className="w-7 h-7 rounded-full bg-slate-900/55 text-white flex items-center justify-center backdrop-blur-xs">
                            <Check className="w-4 h-4 stroke-[3]" />
                          </span>
                        )}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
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

            {/* App Cache Controls (visible inside App Appearance page only) */}
            <AdminAppCacheCard onToast={onToast} />
          </div>
        </div>
      )}

      {/* Tab: App Stickers (Admin upload usable in Comments, Reels chat & Messages) */}
      {subTab === 'stickers' && <AdminStickersTab onToast={onToast} />}
    </div>
  );
};

const AdminStickersTab: React.FC<{ onToast: (msg: string) => void }> = ({ onToast }) => {
  const [stickers, setStickers] = useState<AppSticker[]>([]);
  const [label, setLabel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const loadStickers = useCallback(async () => {
    const list = await fetchAppStickers();
    setStickers(list);
  }, []);

  useEffect(() => {
    void loadStickers();
  }, [loadStickers]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setUploading(true);
    try {
      const created = await uploadAdminSticker(file, label);
      setStickers((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setLabel('');
      onToast(`Uploaded sticker "${created.label}"`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sticker upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (stk: AppSticker) => {
    if (stk.isDefault) return;
    await deleteAdminSticker(stk.id);
    setStickers((prev) => prev.filter((item) => item.id !== stk.id));
    onToast(`Removed sticker "${stk.label}"`);
  };

  const customCount = stickers.filter((s) => !s.isDefault).length;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-[28px] p-5 space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            App Stickers
          </h2>
          <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
            Upload PNG, WebP, GIF, or JPG stickers. Users can send them in Comments, Reels chat, and Messages.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            maxLength={40}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Sticker name (e.g. Party Vibe)"
            className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-slate-50 dark:bg-[#0D0D12] border border-slate-200 dark:border-white/12 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/40 focus:outline-none focus:border-[#9B1FE8]"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="px-5 py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Uploading...' : 'Upload Sticker'}</span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/gif,image/jpeg"
            onChange={(e) => void handleUpload(e)}
            className="hidden"
          />
        </div>

        {errorMsg && (
          <p className="text-xs text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-3.5 py-2">
            {errorMsg}
          </p>
        )}

        <div className="pt-2 space-y-2.5">
          <p className="text-xs font-semibold text-slate-600 dark:text-white/65">
            Custom Stickers ({customCount}) · Built-in Animated ({stickers.length - customCount})
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
            {stickers.map((stk) => (
              <div
                key={stk.id}
                className="relative rounded-2xl bg-slate-50 dark:bg-[#0E0E14] border border-slate-200 dark:border-white/10 p-3 flex flex-col items-center gap-2"
              >
                {!stk.isDefault && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(stk)}
                    aria-label={`Delete ${stk.label}`}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-red-500/15 hover:bg-red-500 text-red-500 hover:text-white flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
                {stk.url ? (
                  <img
                    src={stk.url}
                    alt={stk.label}
                    className="w-14 h-14 object-contain"
                  />
                ) : (
                  <span className="text-4xl leading-none">{stk.emoji || '✨'}</span>
                )}
                <span className="text-[11px] font-semibold text-slate-700 dark:text-white/80 truncate w-full text-center">
                  {stk.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const AdminAppCacheCard: React.FC<{ onToast: (msg: string) => void }> = ({ onToast }) => {
  const [enabled, setEnabled] = useState<boolean>(isAppCacheEnabled);
  const [snapshot, setSnapshot] = useState(() => loadBackgroundAppState());

  const handleToggle = () => {
    const next = !enabled;
    setAppCacheEnabled(next);
    setEnabled(next);
    setSnapshot(loadBackgroundAppState());
    onToast(next ? 'App Cache enabled' : 'App Cache paused');
  };

  const handleClear = () => {
    clearBackgroundAppState();
    setSnapshot(loadBackgroundAppState());
    onToast('App Cache cleared');
  };

  return (
    <div className="rounded-3xl bg-slate-50/90 dark:bg-[#0E0E14] border border-slate-200/80 dark:border-white/10 p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            App Cache &amp; Session
          </h3>
          <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
            {enabled
              ? `${snapshot.activityCount} saved user activity entries · stay signed in enabled`
              : 'Paused — preferences will not persist locally'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggle}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors shrink-0 ${
            enabled
              ? 'bg-[#9B1FE8] text-white'
              : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-white/70'
          }`}
        >
          {enabled ? 'Enabled' : 'Off'}
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-[11px] text-slate-500 dark:text-white/45 truncate">
          {snapshot.lastVisitedAt
            ? `Last updated ${new Date(snapshot.lastVisitedAt).toLocaleString()}`
            : 'No entries stored yet'}
        </span>
        <button
          type="button"
          onClick={handleClear}
          className="px-3 py-1.5 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-slate-300/80 dark:hover:bg-white/15 text-[11px] font-semibold text-slate-800 dark:text-white inline-flex items-center gap-1.5 shrink-0"
        >
          <Trash2 className="w-3 h-3" />
          <span>Clear</span>
        </button>
      </div>
    </div>
  );
};

