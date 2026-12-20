import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { apiUrl, parseJsonResponse } from './api';
import { storage } from './firebase';

export async function generateThumbnailBlobFromVideo(fileOrBlob: Blob): Promise<Blob | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(fileOrBlob);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3500);

    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.25, video.duration ? video.duration / 3 : 0.25);
      } catch {
        // capture current frame immediately if seek fails
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 540;
      canvas.height = video.videoHeight || 960;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        resolve(null);
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          cleanup();
          resolve(blob);
        },
        'image/jpeg',
        0.85
      );
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
  });
}

async function uploadToLocalFallback(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<string> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(blob);
  });

  const res = await fetch(apiUrl('/api/uploads'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, mimeType, base64 }),
  });
  const data = await parseJsonResponse<{ url?: string; error?: string }>(
    res,
    'Upload server is unavailable.'
  );
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Upload failed.');
  }
  return data.url.startsWith('/api/') ? apiUrl(data.url) : data.url;
}

async function blobToClientPreviewUrl(blob: Blob, isVideo: boolean): Promise<string> {
  if (isVideo) {
    return URL.createObjectURL(blob);
  }
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : URL.createObjectURL(blob));
    reader.onerror = () => resolve(URL.createObjectURL(blob));
    reader.readAsDataURL(blob);
  });
}

/**
 * Uploads reel media to Firebase Storage at:
 *   reels/{USER_UID}/{REEL_ID}/video.mp4
 *   reels/{USER_UID}/{REEL_ID}/thumbnail.jpg
 * Falls back to local Express /api/uploads if Firebase Storage rules are not yet enabled.
 */
export async function uploadReelAssets(params: {
  uid: string | null;
  reelId: string;
  mediaBlob: Blob;
  mimeType: string;
}): Promise<{
  videoUrl: string;
  thumbnailUrl: string;
  mediaType: 'video' | 'photo';
  usedFirebaseStorage: boolean;
}> {
  const isVideo = params.mimeType.startsWith('video/');
  const mediaType: 'video' | 'photo' = isVideo ? 'video' : 'photo';

  let thumbBlob: Blob | null = null;
  if (isVideo) {
    thumbBlob = await generateThumbnailBlobFromVideo(params.mediaBlob);
  } else {
    thumbBlob = params.mediaBlob;
  }

  if (params.uid) {
    try {
      const mediaPath = `reels/${params.uid}/${params.reelId}/${isVideo ? 'video.mp4' : 'thumbnail.jpg'}`;
      const mediaRef = ref(storage, mediaPath);
      await uploadBytes(mediaRef, params.mediaBlob, {
        contentType: params.mimeType,
      });
      const videoUrl = await getDownloadURL(mediaRef);

      let thumbnailUrl = videoUrl;
      if (isVideo && thumbBlob) {
        const thumbPath = `reels/${params.uid}/${params.reelId}/thumbnail.jpg`;
        const thumbRef = ref(storage, thumbPath);
        await uploadBytes(thumbRef, thumbBlob, { contentType: 'image/jpeg' });
        thumbnailUrl = await getDownloadURL(thumbRef);
      } else if (!isVideo) {
        thumbnailUrl = videoUrl;
      }

      return {
        videoUrl,
        thumbnailUrl,
        mediaType,
        usedFirebaseStorage: true,
      };
    } catch {
      // Fallback cleanly to local server uploads if Firebase Storage bucket rules reject
    }
  }

  try {
    const videoUrl = await uploadToLocalFallback(
      params.mediaBlob,
      isVideo ? `${params.reelId}_video.mp4` : `${params.reelId}_thumb.jpg`,
      params.mimeType
    );
    let thumbnailUrl = isVideo ? '' : videoUrl;
    if (isVideo && thumbBlob) {
      thumbnailUrl = await uploadToLocalFallback(
        thumbBlob,
        `${params.reelId}_thumbnail.jpg`,
        'image/jpeg'
      ).catch(() => blobToClientPreviewUrl(thumbBlob as Blob, false));
    }

    return {
      videoUrl,
      thumbnailUrl,
      mediaType,
      usedFirebaseStorage: false,
    };
  } catch {
    const videoUrl = await blobToClientPreviewUrl(params.mediaBlob, isVideo);
    const thumbnailUrl = isVideo
      ? thumbBlob
        ? await blobToClientPreviewUrl(thumbBlob, false)
        : ''
      : videoUrl;

    return {
      videoUrl,
      thumbnailUrl,
      mediaType,
      usedFirebaseStorage: false,
    };
  }
}
