import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Mic,
  MicOff,
  MoreHorizontal,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaThumb } from './MediaThumb';

interface CallOverlayProps {
  mode: 'voice' | 'video';
  recipientName: string;
  recipientAvatar?: string;
  selfAvatar?: string;
  onSwitchMode: (nextMode: 'voice' | 'video') => void;
  onEndCall: () => void;
}

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  mode,
  recipientName,
  recipientAvatar,
  selfAvatar,
  onSwitchMode,
  onEndCall,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const selfVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Live call duration timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Optional live camera preview for self PiP in video calls
  useEffect(() => {
    let cancelled = false;
    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraReady(false);
    };

    if (mode !== 'video' || !navigator.mediaDevices?.getUserMedia) {
      stopStream();
      return () => stopStream();
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (selfVideoRef.current) {
          selfVideoRef.current.srcObject = stream;
        }
        setCameraReady(true);
      })
      .catch(() => {
        setCameraReady(false);
      });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [mode, facingMode]);

  const fallbackRecipientImg =
    recipientAvatar || '/src/assets/images/creator_jenny_festival_1797511360912.jpg';
  const fallbackSelfImg =
    selfAvatar || '/src/assets/images/creator_milan_street_1797511360093.jpg';

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F5F7] text-slate-900 flex flex-col px-2.5 pt-2.5 pb-3 sm:p-4 select-none">
      {/* Top Header matching screenshot: Back Circle | Name + Timer Pill | Avatar Circle */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-1 pb-2.5">
        <button
          type="button"
          onClick={onEndCall}
          aria-label="Return to chat"
          className="w-11 h-11 rounded-full bg-white shadow-md shadow-black/5 border border-slate-200/70 flex items-center justify-center text-slate-800 hover:bg-slate-50 transition-colors shrink-0"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center min-w-0">
          <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate max-w-[180px] sm:max-w-[260px]">
            {recipientName}
          </h2>
          <span className="mt-0.5 px-3 py-0.5 rounded-full bg-white border border-slate-200/80 shadow-xs text-[11px] font-semibold text-slate-700 tabular-nums">
            {formatCallDuration(elapsedSeconds)}
          </span>
        </div>

        <div className="w-11 h-11 rounded-full overflow-hidden ring-2 ring-white shadow-md shadow-black/10 shrink-0 bg-slate-200">
          <MediaThumb
            src={fallbackRecipientImg}
            alt={recipientName}
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* Main Rounded Portrait Stage */}
      <div className="flex-1 min-h-0 relative rounded-[28px] overflow-hidden shadow-xl bg-slate-900">
        {mode === 'video' ? (
          <>
            {/* Remote Full-Screen Video / Portrait Backdrop */}
            <MediaThumb
              src={fallbackRecipientImg}
              alt={recipientName}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black/45 pointer-events-none" />

            {/* Picture-in-Picture Self Preview (Top Right) */}
            <div className="absolute top-4 right-4 w-[86px] h-[116px] sm:w-[104px] sm:h-[140px] rounded-[20px] overflow-hidden border-2 border-white/80 shadow-2xl bg-slate-800">
              {cameraReady ? (
                <video
                  ref={selfVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  }`}
                />
              ) : (
                <MediaThumb
                  src={fallbackSelfImg}
                  alt="You"
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          </>
        ) : (
          /* Audio Call Stage matching the same rounded portrait frame & floating bar */
          <div className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden">
            <MediaThumb
              src={fallbackRecipientImg}
              alt=""
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-65"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-900/35 via-slate-900/50 to-slate-900/80" />

            <div className="relative z-10 flex flex-col items-center gap-5 px-6 text-center">
              <div className="relative flex items-center justify-center">
                <span className="absolute w-40 h-40 rounded-full bg-white/15 animate-ping" />
                <span className="absolute w-36 h-36 rounded-full bg-white/20 animate-pulse" />
                <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-white/80 shadow-2xl bg-slate-700">
                  <MediaThumb
                    src={fallbackRecipientImg}
                    alt={recipientName}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <p className="font-display text-2xl font-bold text-white drop-shadow">
                  {recipientName}
                </p>
                <p className="text-sm font-medium text-white/80 tabular-nums">
                  Audio call · {formatCallDuration(elapsedSeconds)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Optional More Menu Popover */}
        {showMoreMenu && (
          <div className="absolute bottom-24 right-4 z-20 w-48 rounded-2xl bg-white/95 backdrop-blur-md border border-white/60 shadow-2xl p-1.5 text-xs font-semibold text-slate-800 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onSwitchMode(mode === 'video' ? 'voice' : 'video');
                setShowMoreMenu(false);
              }}
              className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-100 flex items-center gap-2.5 text-left"
            >
              {mode === 'video' ? (
                <>
                  <Phone className="w-4 h-4 text-[#7C2AE8]" />
                  <span>Switch to Audio Call</span>
                </>
              ) : (
                <>
                  <Video className="w-4 h-4 text-[#7C2AE8]" />
                  <span>Switch to Video Call</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onEndCall();
              }}
              className="w-full px-3 py-2.5 rounded-xl hover:bg-red-50 text-red-600 flex items-center gap-2.5 text-left"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End &amp; Return</span>
            </button>
          </div>
        )}

        {/* Bottom 5-Button Translucent Control Bar matching screenshot */}
        <div className="absolute bottom-5 inset-x-4 z-10 flex items-center justify-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              if (mode === 'video') {
                setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
              } else {
                onSwitchMode('video');
              }
            }}
            aria-label={mode === 'video' ? 'Switch camera' : 'Enable video'}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/25 hover:bg-white/35 backdrop-blur-md border border-white/35 text-white flex items-center justify-center shadow-lg transition-all active:scale-95"
          >
            {mode === 'video' ? (
              <SwitchCamera className="w-5 h-5" />
            ) : (
              <Video className="w-5 h-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg transition-all active:scale-95 ${
              muted
                ? 'bg-white text-slate-900 border-white'
                : 'bg-white/25 hover:bg-white/35 text-white border-white/35'
            }`}
          >
            {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={onEndCall}
            aria-label="End call"
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#FF2A2A] hover:bg-[#E01E1E] text-white flex items-center justify-center shadow-xl shadow-red-600/40 transition-all active:scale-95"
          >
            <PhoneOff className="w-6 h-6" />
          </button>

          <button
            type="button"
            onClick={() => setSpeakerOn((s) => !s)}
            aria-label={speakerOn ? 'Mute speaker' : 'Enable speaker'}
            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg transition-all active:scale-95 ${
              !speakerOn
                ? 'bg-white text-slate-900 border-white'
                : 'bg-white/25 hover:bg-white/35 text-white border-white/35'
            }`}
          >
            {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowMoreMenu((v) => !v)}
            aria-label="More call options"
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/25 hover:bg-white/35 backdrop-blur-md border border-white/35 text-white flex items-center justify-center shadow-lg transition-all active:scale-95"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
