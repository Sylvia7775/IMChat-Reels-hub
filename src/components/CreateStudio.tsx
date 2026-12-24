import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Link2,
  Maximize2,
  Music2,
  Send,
  SwitchCamera,
  Type,
  Upload,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { collection, doc } from 'firebase/firestore';
import { apiUrl, parseJsonResponse } from '../lib/api';
import { db, formatFriendlyError } from '../lib/firebase';
import { parseExternalMediaUrl } from '../lib/externalMedia';
import { executeRecaptcha } from '../lib/recaptcha';
import { uploadReelAssets } from '../lib/reelStorage';
import { MediaThumb } from './MediaThumb';

export interface NewVideoDraft {
  reelId: string;
  title: string;
  caption: string;
  mediaUrl: string;
  thumbnailUrl: string;
  visibility: 'public' | 'followers' | 'private';
  mediaType: 'video' | 'photo' | 'text';
  postMode: 'post' | 'story' | 'template';
  soundTitle: string;
  durationLabel: string;
  effectName: string;
  shareToWeedchat: boolean;
}

interface CreateStudioProps {
  userId: string | null;
  isSignedIn: boolean;
  onRequireAuth: () => void;
  onPublish: (draft: NewVideoDraft) => Promise<void>;
  onCancel: () => void;
}

const EFFECTS = ['Natural', 'Warm Gold', 'Violet Stage', 'Film Noir'] as const;
const EFFECT_CSS: Record<string, string> = {
  Natural: '',
  'Warm Gold': 'saturate(1.2) contrast(1.06) sepia(0.16)',
  'Violet Stage': 'saturate(1.28) contrast(1.1) hue-rotate(-10deg)',
  'Film Noir': 'grayscale(0.85) contrast(1.22)',
};

const TEMPLATE_BACKDROPS = [
  {
    label: 'Festival Glow',
    url: '/src/assets/images/creator_jenny_festival_1797511360912.jpg',
    sound: 'Carnival Glow · Mix',
  },
  {
    label: 'Stage Spotlight',
    url: '/src/assets/images/creator_lisa_live_1797511359527.jpg',
    sound: 'Midnight Encore · Beat',
  },
  {
    label: 'Studio Party',
    url: '/src/assets/images/creator_friends_studio_1797511360596.jpg',
    sound: 'Golden Confetti · Rose',
  },
];

function createDraftReelId(): string {
  try {
    return doc(collection(db, 'reels')).id;
  } catch {
    return `reel_${Date.now()}`;
  }
}

export const CreateStudio: React.FC<CreateStudioProps> = ({
  userId,
  isSignedIn,
  onRequireAuth,
  onPublish,
  onCancel,
}) => {
  const [draftReelId, setDraftReelId] = useState<string>(() => createDraftReelId());
  const [captureMode, setCaptureMode] = useState<'60s' | '15s' | 'Photo' | 'Text'>('Photo');
  const [postMode, setPostMode] = useState<'post' | 'story' | 'template'>('post');
  const [visibility, setVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [effectIdx, setEffectIdx] = useState(0);
  const [showEffectsBar, setShowEffectsBar] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [fitContain, setFitContain] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>(TEMPLATE_BACKDROPS[2].url);
  const [thumbnailUrl, setThumbnailUrl] = useState<string>(TEMPLATE_BACKDROPS[2].url);
  const [previewType, setPreviewType] = useState<'video' | 'photo' | 'text'>('photo');

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [soundTitle, setSoundTitle] = useState('Fall in love with you...');
  const [importUrl, setImportUrl] = useState('');
  const [importSource, setImportSource] = useState<'youtube' | 'gdrive' | 'dropbox' | 'direct'>('youtube');
  const [importingUrl, setImportingUrl] = useState(false);
  const [shareToWeedchat, setShareToWeedchat] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [lastFailedUpload, setLastFailedUpload] = useState<{ blob: Blob; mimeType: string } | null>(
    null
  );
  const [publishing, setPublishing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentEffect = EFFECTS[effectIdx];

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (overrideFacing?: 'user' | 'environment') => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access unavailable in this browser. Use Upload or Studio Templates.');
      return;
    }
    try {
      const targetFacing = overrideFacing || facingMode;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: targetFacing },
        audio: captureMode === '60s' || captureMode === '15s',
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraError('Camera permission denied. Upload a clip or pick a Studio frame below.');
    }
  };

  const handleFlipCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (cameraActive) {
      stopCamera();
      await startCamera(nextFacing);
    }
  };

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraActive]);

  const uploadBlobToStorage = async (blob: Blob, mimeType: string) => {
    setUploading(true);
    setUploadProgress(5);
    setLastFailedUpload(null);
    setStatusError(null);
    try {
      const result = await uploadReelAssets({
        uid: userId,
        reelId: draftReelId,
        mediaBlob: blob,
        mimeType,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setPreviewUrl(result.videoUrl);
      setThumbnailUrl(result.thumbnailUrl || result.videoUrl);
      setPreviewType(result.mediaType);
      setUploadProgress(100);
    } catch (err) {
      setLastFailedUpload({ blob, mimeType });
      setStatusError(formatFriendlyError(err, 'Upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    if (file.size > 24 * 1024 * 1024) {
      setStatusError('Please select a video or image under 24 MB.');
      return;
    }
    await uploadBlobToStorage(file, file.type || 'video/mp4');
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 60));
    }
  };

  const handleImportFromUrl = async () => {
    const trimmed = importUrl.trim();
    if (!trimmed) {
      const hint =
        importSource === 'youtube'
          ? 'Paste a YouTube Shorts link (e.g. https://youtube.com/shorts/...).'
          : importSource === 'gdrive'
            ? 'Paste a shared Google Drive video link (Anyone with the link).'
            : importSource === 'dropbox'
              ? 'Paste a shared Dropbox video link.'
              : 'Paste a video URL from www.imchat.im or a direct MP4/WebM link.';
      setStatusError(hint);
      return;
    }
    stopCamera();
    setImportingUrl(true);
    setStatusError(null);
    try {
      // Handle YouTube Shorts, Google Drive, Dropbox, and direct media URLs client-side instantly
      const external = parseExternalMediaUrl(trimmed);
      if (external) {
        setPreviewUrl(external.playableUrl);
        setThumbnailUrl(external.thumbnailUrl || external.playableUrl);
        setPreviewType(external.mediaType);
        if (!title.trim()) {
          setTitle(
            external.provider === 'youtube'
              ? 'YouTube Short'
              : external.provider === 'gdrive'
                ? 'Google Drive Reel'
                : external.provider === 'dropbox'
                  ? 'Dropbox Reel'
                  : 'Imported Reel'
          );
        }
        setImportUrl('');
        return;
      }

      if (importSource === 'youtube') {
        throw new Error('Enter a valid YouTube Shorts or YouTube URL (e.g. https://youtube.com/shorts/...).');
      }
      if (importSource === 'gdrive') {
        throw new Error('Enter a valid Google Drive file URL (e.g. https://drive.google.com/file/d/.../view).');
      }
      if (importSource === 'dropbox') {
        throw new Error('Enter a valid Dropbox share link (e.g. https://www.dropbox.com/s/.../video.mp4?dl=0).');
      }

      const recaptchaToken = await executeRecaptcha('import_reel_url').catch(() => null);
      const res = await fetch(apiUrl('/api/reels/import-url'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(recaptchaToken ? { 'X-Recaptcha-Token': recaptchaToken } : {}),
        },
        body: JSON.stringify({ url: trimmed, title: title.trim() }),
      });
      const data = await parseJsonResponse<{
        url?: string;
        mediaType?: 'video' | 'photo';
        error?: string;
      }>(
        res,
        'Could not import from that URL right now. Try a YouTube Shorts, Google Drive, Dropbox, or direct MP4 link.'
      );
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not import video from that URL.');
      }

      if (userId && data.url.startsWith('/api/uploads/')) {
        const fetched = await fetch(apiUrl(data.url));
        if (fetched.ok) {
          const blob = await fetched.blob();
          await uploadBlobToStorage(
            blob,
            blob.type || (data.mediaType === 'video' ? 'video/mp4' : 'image/jpeg')
          );
          if (!title.trim()) {
            setTitle('Imported from imchat');
          }
          setImportUrl('');
          return;
        }
      }

      setPreviewUrl(data.url);
      setThumbnailUrl(data.url);
      setPreviewType(data.mediaType || 'video');
      if (!title.trim()) {
        setTitle('Imported from imchat');
      }
      setImportUrl('');
    } catch (err) {
      setStatusError(formatFriendlyError(err, 'Failed to import video URL.'));
    } finally {
      setImportingUrl(false);
    }
  };

  const previewExternal = parseExternalMediaUrl(previewUrl);

  const handleShutterPress = async () => {
    if (captureMode === 'Text') {
      stopCamera();
      setPreviewType('text');
      if (!title.trim()) setTitle('Late night thoughts on imchat');
      return;
    }

    if (!cameraActive) {
      await startCamera();
      return;
    }

    if (captureMode === 'Photo') {
      const videoEl = videoRef.current;
      if (!videoEl) return;
      const canvas = document.createElement('canvas');
      canvas.width = videoEl.videoWidth || 720;
      canvas.height = videoEl.videoHeight || 1280;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              void uploadBlobToStorage(blob, 'image/jpeg');
              stopCamera();
            }
          },
          'image/jpeg',
          0.9
        );
      }
      return;
    }

    // Video recording (15s / 60s)
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (streamRef.current) {
      chunksRef.current = [];
      const recorder = new MediaRecorder(streamRef.current);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/mp4' });
        void uploadBlobToStorage(blob, 'video/mp4');
        stopCamera();
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireAuth();
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setStatusError('Add a short title before posting.');
      return;
    }
    setPublishing(true);
    setStatusError(null);
    try {
      const resolvedUrl = previewType === 'text' ? TEMPLATE_BACKDROPS[0].url : previewUrl;
      const resolvedThumb = previewType === 'text' ? TEMPLATE_BACKDROPS[0].url : thumbnailUrl || resolvedUrl;
      await onPublish({
        reelId: draftReelId,
        title: cleanTitle.slice(0, 160),
        caption: caption.trim().slice(0, 300),
        mediaUrl: resolvedUrl,
        thumbnailUrl: resolvedThumb,
        visibility,
        mediaType: previewType,
        postMode,
        soundTitle: soundTitle.trim().slice(0, 100) || 'Original Sound',
        durationLabel:
          captureMode === '60s' ? '0:60' : captureMode === '15s' ? '0:15' : captureMode,
        effectName: currentEffect,
        shareToWeedchat,
      });
      setDraftReelId(createDraftReelId());
    } catch (err) {
      setStatusError(formatFriendlyError(err, 'Failed to publish.'));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pb-24 lg:pb-8 px-4 pt-4">
      {/* Left: Camera / Visual Capture Frame matching top-center screenshot */}
      <div className="lg:col-span-6 flex justify-center">
        <div className="relative w-full max-w-[380px] aspect-[9/16] rounded-[32px] overflow-hidden bg-[#121218] border border-white/10 shadow-2xl">
          {/* Live Camera or Preview */}
          {cameraActive ? (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              style={{ filter: EFFECT_CSS[currentEffect] }}
              className={`w-full h-full ${fitContain ? 'object-contain bg-black' : 'object-cover'}`}
            />
          ) : previewExternal?.isEmbed && previewExternal.embedUrl ? (
            <iframe
              src={previewExternal.embedUrl}
              title={title || previewExternal.label}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="w-full h-full border-0 bg-black"
            />
          ) : previewType === 'video' ? (
            <video
              src={previewExternal?.provider === 'dropbox' ? previewExternal.playableUrl : previewUrl}
              autoPlay
              loop
              muted
              playsInline
              style={{ filter: EFFECT_CSS[currentEffect] }}
              className={`w-full h-full ${fitContain ? 'object-contain bg-black' : 'object-cover'}`}
            />
          ) : previewType === 'text' ? (
            <div
              style={{ filter: EFFECT_CSS[currentEffect] }}
              className="w-full h-full bg-gradient-to-br from-[#2E1154] via-[#170F27] to-[#09090D] flex flex-col items-center justify-center p-8 text-center"
            >
              <Type className="w-8 h-8 text-[#D946EF] mb-4" />
              <p className="font-display text-2xl font-bold text-white leading-snug">
                {title.trim() || 'Your story text appears here'}
              </p>
              {caption.trim() && (
                <p className="mt-3 text-sm text-white/75">{caption}</p>
              )}
            </div>
          ) : (
            <div style={{ filter: EFFECT_CSS[currentEffect] }} className="w-full h-full">
              <MediaThumb
                src={previewUrl}
                alt="Capture preview"
                className={`w-full h-full ${fitContain ? 'object-contain bg-black' : 'object-cover'}`}
              />
            </div>
          )}

          {/* Top Bar inside Studio Frame matching screenshot: X | Sound Pill */}
          <div className="absolute inset-x-0 top-0 p-4 bg-gradient-to-b from-black/70 to-transparent flex items-center gap-3 z-20">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onCancel();
              }}
              aria-label="Close studio"
              className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/70 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('reel-sound');
                el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                el?.focus();
              }}
              className="flex-1 min-w-0 max-w-[230px] mx-auto px-3.5 py-2 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5 hover:bg-black/65 transition-colors"
            >
              <Music2 className="w-3.5 h-3.5 text-white shrink-0" />
              <span className="truncate">{soundTitle || 'Add sound'}</span>
            </button>

            <div className="w-9 shrink-0" aria-hidden="true" />
          </div>

          {/* Right Vertical Tool Rail matching screenshot */}
          <div className="absolute right-3.5 top-16 z-20 flex flex-col items-center gap-4">
            <button
              type="button"
              onClick={() => void handleFlipCamera()}
              aria-label="Flip camera"
              title="Flip camera"
              className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/60 backdrop-blur-sm text-white flex items-center justify-center transition-colors"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setFlashOn((f) => !f)}
              aria-label="Toggle flash"
              title={flashOn ? 'Flash On' : 'Flash Auto'}
              className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                flashOn
                  ? 'bg-amber-400/90 text-slate-900'
                  : 'bg-black/35 hover:bg-black/60 text-white'
              }`}
            >
              <Zap className={`w-5 h-5 ${flashOn ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                setCaptureMode('Text');
                setPreviewType('text');
              }}
              aria-label="Text overlay mode"
              title="Text"
              className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                captureMode === 'Text'
                  ? 'bg-[#9B1FE8] text-white'
                  : 'bg-black/35 hover:bg-black/60 text-white'
              }`}
            >
              <Type className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setFitContain((c) => !c)}
              aria-label="Toggle fit or fill preview"
              title={fitContain ? 'Fill frame' : 'Fit frame'}
              className={`w-9 h-9 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
                fitContain
                  ? 'bg-white text-slate-900'
                  : 'bg-black/35 hover:bg-black/60 text-white'
              }`}
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>

          {cameraError && (
            <div className="absolute top-16 left-4 right-14 rounded-2xl bg-black/80 border border-white/15 px-3 py-2 text-xs text-white/85 text-center z-20">
              {cameraError}
            </div>
          )}

          {/* Bottom Capture Controls matching Screenshot */}
          <div className="absolute inset-x-0 bottom-0 pt-10 pb-5 px-4 bg-gradient-to-t from-black/95 via-black/75 to-transparent space-y-4">
            {/* Effects Strip when toggled */}
            {showEffectsBar && (
              <div className="flex items-center justify-center gap-2">
                {EFFECTS.map((eff, idx) => (
                  <button
                    key={eff}
                    type="button"
                    onClick={() => setEffectIdx(idx)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                      effectIdx === idx
                        ? 'bg-[#9B1FE8] text-white'
                        : 'bg-white/15 text-white/80 hover:bg-white/25'
                    }`}
                  >
                    {eff}
                  </button>
                ))}
              </div>
            )}

            {/* 60s | 15s | Photo | Text */}
            <div className="flex items-center justify-center gap-2">
              {(['60s', '15s', 'Photo', 'Text'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setCaptureMode(mode);
                    if (mode === 'Text') {
                      setPreviewType('text');
                    } else if (previewType === 'text') {
                      setPreviewType('photo');
                    }
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                    captureMode === mode
                      ? 'bg-[#9B1FE8] text-white'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {/* Effects — RED Shutter — Upload */}
            <div className="flex items-center justify-around">
              <button
                type="button"
                onClick={() => setShowEffectsBar((s) => !s)}
                className="flex flex-col items-center gap-1.5 text-white/95 hover:text-white min-w-[54px]"
              >
                <div
                  className="w-11 h-11 rounded-xl overflow-hidden border border-white/30 shadow-md relative bg-black/40"
                  style={{ filter: EFFECT_CSS['Violet Stage'] }}
                >
                  <MediaThumb
                    src={TEMPLATE_BACKDROPS[0].url}
                    alt="Effects preview"
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="text-[11px] font-medium">Effects</span>
              </button>

              <button
                type="button"
                onClick={handleShutterPress}
                aria-label={recording ? 'Stop recording' : 'Capture or start camera'}
                className="w-[74px] h-[74px] rounded-full border-4 border-white flex items-center justify-center p-1 transition-transform active:scale-95 shadow-xl"
              >
                <div
                  className={`w-full h-full transition-all ${
                    recording
                      ? 'rounded-xl scale-50 bg-[#EF4444]'
                      : 'rounded-full bg-[#EF4444] hover:bg-[#DC2626]'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center gap-1.5 text-white/95 hover:text-white min-w-[54px]"
              >
                <div className="w-11 h-11 rounded-xl overflow-hidden border border-white/30 shadow-md flex items-center justify-center relative bg-black/40">
                  {uploading ? (
                    <Upload className="w-5 h-5 animate-bounce text-white" />
                  ) : (
                    <MediaThumb
                      src={previewType === 'photo' ? previewUrl : thumbnailUrl || TEMPLATE_BACKDROPS[2].url}
                      alt="Upload media"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <span className="text-[11px] font-medium">
                  {uploading ? 'Uploading' : 'Upload'}
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {/* Post | Story | Templates */}
            <div className="flex items-center justify-center gap-6 pt-1 border-t border-white/10">
              {(['post', 'story', 'template'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPostMode(tab)}
                  className={`pb-1 text-xs font-semibold capitalize transition-colors border-b-2 ${
                    postMode === tab
                      ? 'text-white border-[#9B1FE8]'
                      : 'text-white/55 border-transparent hover:text-white/85'
                  }`}
                >
                  {tab === 'template' ? 'Templates' : tab}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Publish Details & WeedChat Auto-Share */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-6 bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 rounded-3xl p-6 space-y-5 shadow-sm dark:shadow-none"
      >
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">Publish Short Video</h2>
          <p className="text-sm text-slate-600 dark:text-white/60">
            Upload a clip, snap from your camera, or import a video URL from www.imchat.im or your connected AI Studio app.
          </p>
        </div>

        {/* Share Video from URL: YouTube Shorts / Google Drive / Dropbox / Direct */}
        <div className="space-y-2.5 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="reel-import-url" className="block text-xs font-semibold text-slate-800 dark:text-white/85">
              Share Video from URL
            </label>
            {previewExternal && (
              <span className="px-2 py-0.5 rounded-full bg-[#9B1FE8]/15 text-[#9B1FE8] dark:text-[#D946EF] text-[10px] font-semibold">
                {previewExternal.label} ready
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: 'youtube', label: 'YouTube Shorts' },
                { id: 'gdrive', label: 'Google Drive' },
                { id: 'dropbox', label: 'Dropbox' },
                { id: 'direct', label: 'Direct / imchat' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  setImportSource(src.id);
                  setStatusError(null);
                }}
                className={`px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                  importSource === src.id
                    ? 'bg-[#9B1FE8] border-[#9B1FE8] text-white'
                    : 'bg-slate-50 dark:bg-[#14141B] border-slate-200 dark:border-white/10 text-slate-600 dark:text-white/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Link2 className="w-4 h-4 text-[#9B1FE8] dark:text-[#B656F5] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="reel-import-url"
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder={
                  importSource === 'youtube'
                    ? 'https://youtube.com/shorts/...'
                    : importSource === 'gdrive'
                      ? 'https://drive.google.com/file/d/.../view'
                      : importSource === 'dropbox'
                        ? 'https://www.dropbox.com/s/.../video.mp4?dl=0'
                        : 'https://www.imchat.im/... or https://.../video.mp4'
                }
                className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
              />
            </div>
            <button
              type="button"
              disabled={importingUrl || uploading}
              onClick={() => void handleImportFromUrl()}
              className="px-4 py-2.5 rounded-xl bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60 transition-colors"
            >
              {importingUrl ? 'Adding...' : 'Add Link'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-white/45">
            {importSource === 'youtube'
              ? 'Paste any YouTube Shorts, youtu.be, or YouTube watch link to embed it right in Reels.'
              : importSource === 'gdrive'
                ? 'Set the file access in Google Drive to "Anyone with the link" so viewers can play it.'
                : importSource === 'dropbox'
                  ? 'Paste a shared Dropbox video link — it converts automatically for smooth Reels playback.'
                  : 'Accepts video links from www.imchat.im, direct MP4/WebM files, YouTube Shorts, Google Drive, or Dropbox.'}
          </p>
        </div>

        {/* Template quick picker */}
        {postMode === 'template' && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-white/70">
              Studio Backdrops
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {TEMPLATE_BACKDROPS.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setPreviewUrl(tpl.url);
                    setThumbnailUrl(tpl.url);
                    setPreviewType('photo');
                    setSoundTitle(tpl.sound);
                  }}
                  className={`relative rounded-2xl overflow-hidden aspect-[4/5] border transition-all ${
                    previewUrl === tpl.url
                      ? 'border-[#9B1FE8] ring-2 ring-[#9B1FE8]/40'
                      : 'border-slate-200 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/30'
                  }`}
                >
                  <MediaThumb src={tpl.url} alt={tpl.label} className="w-full h-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 to-transparent text-left">
                    <span className="text-[11px] font-semibold text-white">{tpl.label}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="reel-title" className="block text-xs font-medium text-slate-700 dark:text-white/75">
            Title
          </label>
          <input
            id="reel-title"
            type="text"
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Backstage Golden Hour"
            className="w-full px-4 py-3 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reel-caption" className="block text-xs font-medium text-slate-700 dark:text-white/75">
            Caption
          </label>
          <textarea
            id="reel-caption"
            rows={3}
            maxLength={300}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Share the moment or drop a prompt for imchat.im..."
            className="w-full px-4 py-3 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8] resize-none"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="reel-sound" className="block text-xs font-medium text-slate-700 dark:text-white/75">
            Sound Track
          </label>
          <div className="relative">
            <Music2 className="w-4 h-4 text-[#9B1FE8] dark:text-[#B656F5] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              id="reel-sound"
              type="text"
              maxLength={100}
              value={soundTitle}
              onChange={(e) => setSoundTitle(e.target.value)}
              className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#9B1FE8]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700 dark:text-white/75">Visibility</span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'public', label: 'Public' },
                { id: 'followers', label: 'Followers' },
                { id: 'private', label: 'Private' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVisibility(opt.id)}
                className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                  visibility === opt.id
                    ? 'bg-[#9B1FE8]/15 dark:bg-[#9B1FE8]/20 border-[#9B1FE8] text-[#7C3AED] dark:text-white'
                    : 'bg-white dark:bg-[#0D0D12] border-slate-200 dark:border-white/10 text-slate-600 dark:text-white/65 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Share to WeedChat Toggle */}
        <button
          type="button"
          onClick={() => setShareToWeedchat((s) => !s)}
          className="w-full flex items-center justify-between gap-4 px-4 py-3.5 rounded-2xl bg-white dark:bg-[#0D0D12] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 transition-colors text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#9B1FE8]/15 dark:bg-[#9B1FE8]/20 text-[#9B1FE8] dark:text-[#D946EF] flex items-center justify-center shrink-0">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Auto-share to imchat.im</p>
              <p className="text-xs text-slate-500 dark:text-white/55">Send this reel card to your connected imchat room</p>
            </div>
          </div>
          <div
            className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
              shareToWeedchat ? 'bg-[#9B1FE8] text-white' : 'bg-slate-200 dark:bg-white/10 text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </div>
        </button>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-white/70 tabular-nums">
              <span>Uploading media...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#9B1FE8] transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, uploadProgress))}%` }}
              />
            </div>
          </div>
        )}

        {statusError && (
          <div className="flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 rounded-xl px-3.5 py-2.5">
            <p className="break-words overflow-hidden leading-relaxed">
              {formatFriendlyError(statusError, 'Unable to complete this action.')}
            </p>
            {lastFailedUpload && !uploading && (
              <button
                type="button"
                onClick={() => void uploadBlobToStorage(lastFailedUpload.blob, lastFailedUpload.mimeType)}
                className="px-3 py-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-3 rounded-full bg-slate-200 dark:bg-white/10 hover:bg-slate-300 dark:hover:bg-white/15 text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            <span>Choose File</span>
          </button>

          <button
            type="submit"
            disabled={publishing || uploading}
            className="flex-1 min-h-[46px] px-6 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {publishing
              ? 'Publishing...'
              : isSignedIn
                ? 'Post Reel'
                : 'Sign in to Post'}
          </button>
        </div>
      </form>

      <footer className="flex items-center justify-end pt-3 border-t border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-white/50">
        <span>Your uploads are deletion-protected by default.</span>
      </footer>
    </div>
  );
};
