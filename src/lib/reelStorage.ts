import { getDownloadURL, ref, uploadBytes, uploadBytesResumable } from 'firebase/storage';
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

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadToImageKit(
  blob: Blob,
  fileName: string,
  mimeType: string,
  folder?: string
): Promise<{ url: string; thumbnailUrl?: string; fileId?: string }> {
  const base64 = await blobToBase64(blob);
  const res = await fetch(apiUrl('/api/imagekit/upload'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, mimeType, base64, folder }),
  });
  const data = await parseJsonResponse<{
    url?: string;
    thumbnailUrl?: string;
    fileId?: string;
    error?: string;
    configured?: boolean;
  }>(res, 'ImageKit.io upload endpoint is unavailable.');

  if (!res.ok || !data.url) {
    throw new Error(data.error || 'ImageKit.io upload failed.');
  }
  return {
    url: data.url,
    thumbnailUrl: data.thumbnailUrl,
    fileId: data.fileId,
  };
}

async function uploadToLocalFallback(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<string> {
  const base64 = await blobToBase64(blob);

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

export type ReelStorageProvider = 'imagekit' | 'firebase' | 'local' | 'client';

/**
 * Uploads reel video/image and thumbnail using ImageKit.io as the default storage provider.
 * Falls back cleanly to Firebase Storage -> local Express /api/uploads -> client preview URL
 * if ImageKit.io credentials are not yet configured or unreachable.
 */
export async function uploadReelAssets(params: {
  uid: string | null;
  reelId: string;
  mediaBlob: Blob;
  mimeType: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  videoUrl: string;
  thumbnailUrl: string;
  mediaType: 'video' | 'photo';
  provider: ReelStorageProvider;
  usedFirebaseStorage: boolean;
}> {
  const isVideo = params.mimeType.startsWith('video/');
  const mediaType: 'video' | 'photo' = isVideo ? 'video' : 'photo';

  params.onProgress?.(8);

  let thumbBlob: Blob | null = null;
  if (isVideo) {
    thumbBlob = await generateThumbnailBlobFromVideo(params.mediaBlob);
  } else {
    thumbBlob = params.mediaBlob;
  }

  params.onProgress?.(18);

  // 1. Default provider: ImageKit.io cloud video & image storage
  try {
    const mediaFolder = params.uid ? `reels/${params.uid}` : 'reels';
    const uploaded = await uploadToImageKit(
      params.mediaBlob,
      isVideo ? `${params.reelId}_video.mp4` : `${params.reelId}_image.jpg`,
      params.mimeType,
      mediaFolder
    );

    let thumbnailUrl = isVideo ? uploaded.thumbnailUrl || '' : uploaded.url;
    if (isVideo && thumbBlob && !thumbnailUrl) {
      const thumbUploaded = await uploadToImageKit(
        thumbBlob,
        `${params.reelId}_thumbnail.jpg`,
        'image/jpeg',
        `${mediaFolder}/thumbnails`
      ).catch(() => null);
      if (thumbUploaded?.url) {
        thumbnailUrl = thumbUploaded.url;
      }
    }

      params.onProgress?.(100);
      return {
        videoUrl: uploaded.url,
        thumbnailUrl: thumbnailUrl || (isVideo ? '' : uploaded.url),
        mediaType,
        provider: 'imagekit',
        usedFirebaseStorage: false,
      };
    } catch {
      // Fall back seamlessly if ImageKit.io keys are not configured yet
    }

  // 2. Secondary fallback: Firebase Storage with real upload progress
  if (params.uid) {
    try {
      const mediaPath = `reels/${params.uid}/${params.reelId}/${isVideo ? 'video.mp4' : 'thumbnail.jpg'}`;
      const mediaRef = ref(storage, mediaPath);
      const videoUrl = await new Promise<string>((resolve, reject) => {
        const task = uploadBytesResumable(mediaRef, params.mediaBlob, {
          contentType: params.mimeType,
        });
        task.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.min(88, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
              params.onProgress?.(Math.max(20, pct));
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

      let thumbnailUrl = videoUrl;
      if (isVideo && thumbBlob) {
        const thumbPath = `reels/${params.uid}/${params.reelId}/thumbnail.jpg`;
        const thumbRef = ref(storage, thumbPath);
        await uploadBytes(thumbRef, thumbBlob, { contentType: 'image/jpeg' });
        thumbnailUrl = await getDownloadURL(thumbRef);
      } else if (!isVideo) {
        thumbnailUrl = videoUrl;
      }

      params.onProgress?.(100);

      return {
        videoUrl,
        thumbnailUrl,
        mediaType,
        provider: 'firebase',
        usedFirebaseStorage: true,
      };
    } catch {
      // Fallback cleanly to local server uploads if Firebase Storage bucket rules reject
    }
  }

  // 3. Tertiary fallback: local Express /api/uploads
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
      provider: 'local',
      usedFirebaseStorage: false,
    };
  } catch {
    // 4. Final fallback: in-browser preview URL so creator flow never stalls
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
      provider: 'client',
      usedFirebaseStorage: false,
    };
  }
}

