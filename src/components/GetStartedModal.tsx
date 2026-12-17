import React from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { MediaThumb } from './MediaThumb';

interface GetStartedModalProps {
  onSignInWithGoogle: () => void;
  onContinueGuest: () => void;
  isSigningIn: boolean;
  errorMessage: string | null;
}

export const GetStartedModal: React.FC<GetStartedModalProps> = ({
  onSignInWithGoogle,
  onContinueGuest,
  isSigningIn,
  errorMessage,
}) => {
  return (
    <div className="fixed inset-0 z-50 bg-[#09090D] flex items-center justify-center p-0 sm:p-6">
      <div className="relative w-full h-full sm:h-auto sm:max-h-[760px] sm:max-w-[430px] bg-[#14141B] sm:rounded-[32px] overflow-hidden border-0 sm:border sm:border-white/10 shadow-2xl flex flex-col">
        {/* Top Atmospheric Backdrop matching Screenshot */}
        <div className="relative h-64 sm:h-72 shrink-0 overflow-hidden">
          <MediaThumb
            src="/src/assets/images/creator_jenny_festival_1797511360912.jpg"
            alt="imchat reels creators"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#14141B] via-[#14141B]/35 to-black/30" />
          <button
            type="button"
            onClick={onContinueGuest}
            aria-label="Back to feed"
            className="absolute top-5 left-5 w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/75 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom Sheet Auth Area */}
        <div className="flex-1 bg-[#14141B] -mt-6 rounded-t-3xl px-6 pt-8 pb-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="text-center space-y-2">
              <h1 className="font-display text-3xl font-bold tracking-tight text-white">
                Get started
              </h1>
              <p className="text-sm text-white/65 max-w-xs mx-auto">
                Sign in to publish short videos on imchat reels, follow creators, and message directly on imchat.im.
              </p>
            </div>

            {errorMessage && (
              <div className="rounded-2xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-xs text-red-200 text-center">
                {errorMessage}
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={onSignInWithGoogle}
                className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#1E1E28] hover:bg-[#272734] border border-white/12 text-white text-sm font-semibold flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
              </button>

              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-xs text-white/45">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <button
                type="button"
                onClick={onContinueGuest}
                className="w-full min-h-[48px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors shadow-lg shadow-[#9B1FE8]/25"
              >
                Continue browsing as guest
              </button>
            </div>
          </div>

          <div className="pt-6 flex items-center justify-center gap-2 text-xs text-white/50">
            <ShieldCheck className="w-4 h-4 text-[#B656F5] shrink-0" />
            <span>Verified Google account syncs with Firestore &amp; WeedChat</span>
          </div>
        </div>
      </div>
    </div>
  );
};
