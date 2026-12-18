import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  IMCHAT_AISTUDIO_URL,
  buildImchatEmbeddedAuthUrl,
  buildImchatProfileUrl,
} from '../lib/imchat';
import { executeRecaptcha } from '../lib/recaptcha';
import { MediaThumb } from './MediaThumb';

export interface ImchatSessionUser {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  profileImage: string;
  bio: string;
  category: string;
  signupSource: 'imchat_reels' | 'imchat_app';
}

interface GetStartedModalProps {
  onSignInWithGoogle: () => void;
  onImchatAuthSuccess: (payload: {
    token: string;
    user: ImchatSessionUser;
    redirectTarget: 'reel_profile' | 'imchat_profile';
    imchatProfileUrl: string;
  }) => void;
  onContinueGuest: (guestName: string) => void;
  onCloseAfterSignup?: () => void;
  initialGuestName?: string;
  forceGuestNamePrompt?: boolean;
  isSigningIn: boolean;
  errorMessage: string | null;
}

const RESERVED_GUEST_NAMES = new Set(['guest', '@guest', 'guest creator', '@guest_creator', 'anonymous']);

export const GetStartedModal: React.FC<GetStartedModalProps> = ({
  onSignInWithGoogle,
  onImchatAuthSuccess,
  onContinueGuest,
  onCloseAfterSignup,
  initialGuestName = '',
  forceGuestNamePrompt = false,
  isSigningIn,
  errorMessage,
}) => {
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'embed'>('login');
  const [embedMode, setEmbedMode] = useState<'login' | 'signup'>('login');

  const [showGuestNameForm, setShowGuestNameForm] = useState(forceGuestNamePrompt);
  const [guestNameInput, setGuestNameInput] = useState(initialGuestName);

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [signupName, setSignupName] = useState('');
  const [signupUsername, setSignupUsername] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupAvatar, setSignupAvatar] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [imchatRedirectState, setImchatRedirectState] = useState<{
    username: string;
    profileUrl: string;
  } | null>(null);

  useEffect(() => {
    if (forceGuestNamePrompt) {
      setShowGuestNameForm(true);
    }
  }, [forceGuestNamePrompt]);

  const combinedError = localError || errorMessage;

  const handleGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = guestNameInput.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2) {
      setLocalError('Please enter your name (at least 2 characters) to continue as a guest.');
      return;
    }
    if (trimmed.startsWith('@') || RESERVED_GUEST_NAMES.has(trimmed.toLowerCase())) {
      setLocalError('Please enter your real name instead of a guest username.');
      return;
    }
    setLocalError(null);
    onContinueGuest(trimmed.slice(0, 60));
  };

  const handleRequestGuestAccess = () => {
    setLocalError(null);
    setShowGuestNameForm(true);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    try {
      const recaptchaToken = await executeRecaptcha('imchat_login');
      const res = await fetch('/api/imchat/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(recaptchaToken ? { 'X-Recaptcha-Token': recaptchaToken } : {}),
        },
        body: JSON.stringify({
          mode: 'login',
          email: loginIdentifier.includes('@') ? loginIdentifier.trim() : '',
          username: !loginIdentifier.includes('@') ? loginIdentifier.trim() : '',
          password: loginPassword,
          recaptchaToken,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: ImchatSessionUser;
        redirectTarget?: 'reel_profile' | 'imchat_profile';
        imchatProfileUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Login failed.');
      }
      onImchatAuthSuccess({
        token: data.token,
        user: data.user,
        redirectTarget: 'reel_profile',
        imchatProfileUrl:
          data.imchatProfileUrl || buildImchatProfileUrl(data.user.username),
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to log in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (signupSource: 'imchat_reels' | 'imchat_app') => {
    setLocalError(null);
    setSubmitting(true);
    try {
      const recaptchaToken = await executeRecaptcha('imchat_signup');
      const res = await fetch('/api/imchat/auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(recaptchaToken ? { 'X-Recaptcha-Token': recaptchaToken } : {}),
        },
        body: JSON.stringify({
          mode: 'signup',
          displayName: signupName.trim(),
          username: signupUsername.trim(),
          email: signupEmail.trim(),
          password: signupPassword,
          avatarUrl: signupAvatar.trim(),
          signupSource,
          recaptchaToken,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: ImchatSessionUser;
        redirectTarget?: 'reel_profile' | 'imchat_profile';
        imchatProfileUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Sign up failed.');
      }

      const targetProfileUrl =
        data.imchatProfileUrl || buildImchatProfileUrl(data.user.username);

      if (signupSource === 'imchat_app') {
        setImchatRedirectState({
          username: data.user.username,
          profileUrl: targetProfileUrl,
        });
      }

      onImchatAuthSuccess({
        token: data.token,
        user: data.user,
        redirectTarget: signupSource === 'imchat_app' ? 'imchat_profile' : 'reel_profile',
        imchatProfileUrl: targetProfileUrl,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to complete sign up.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#09090D]/95 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
      <div className="relative w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-[460px] bg-[#14141B] sm:rounded-[32px] overflow-hidden border-0 sm:border sm:border-white/10 shadow-2xl flex flex-col">
        {/* Compact Atmospheric Header */}
        <div className="relative h-40 sm:h-44 shrink-0 overflow-hidden">
          <MediaThumb
            src="/src/assets/images/creator_jenny_festival_1797511360912.jpg"
            alt="imchat reels creators"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#14141B] via-[#14141B]/50 to-black/35" />
          <button
            type="button"
            onClick={() => {
              if (imchatRedirectState && onCloseAfterSignup) {
                onCloseAfterSignup();
              } else if (showGuestNameForm) {
                setShowGuestNameForm(false);
                setLocalError(null);
              } else {
                handleRequestGuestAccess();
              }
            }}
            aria-label={showGuestNameForm ? 'Back to sign in options' : 'Enter guest name'}
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/75 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="absolute bottom-3 inset-x-5 text-center">
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              {showGuestNameForm ? 'Guest Identification' : 'imchat & imchat reels'}
            </h1>
            <p className="text-xs text-white/70 mt-0.5">
              {showGuestNameForm
                ? 'Type your name to continue — guests are identified by name'
                : 'Sign in to open your reel profile, or sign up with imchat.im'}
            </p>
          </div>
        </div>

        {/* Mode Switcher: Log in | Sign up | imchat.im Embed */}
        {!showGuestNameForm && (
          <div className="px-5 pt-2 pb-3 border-b border-white/10 bg-[#14141B]">
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#0D0D12] border border-white/10">
              {(
                [
                  { id: 'login', label: 'Log in' },
                  { id: 'signup', label: 'Sign up' },
                  { id: 'embed', label: 'imchat.im' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setAuthTab(t.id);
                    setLocalError(null);
                    setImchatRedirectState(null);
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                    authTab === t.id
                      ? 'bg-[#9B1FE8] text-white shadow'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scrollable Auth Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {combinedError && (
            <div className="rounded-2xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-xs text-red-200 text-center">
              {combinedError}
            </div>
          )}

          {showGuestNameForm ? (
            <form onSubmit={handleGuestSubmit} className="space-y-4">
              <div className="rounded-2xl bg-[#1A1426] border border-[#9B1FE8]/35 p-4 space-y-2 text-center">
                <div className="w-11 h-11 rounded-2xl bg-[#9B1FE8]/20 text-[#E040FB] flex items-center justify-center mx-auto">
                  <UserCheck className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-white">Your Name Is Required</p>
                <p className="text-xs text-white/65 leading-relaxed">
                  To browse, comment, or customize your guest profile, enter your name below. Guest usernames are disabled.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="guest-full-name" className="block text-xs font-semibold text-white/80">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="guest-full-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    autoFocus
                    value={guestNameInput}
                    onChange={(e) => setGuestNameInput(e.target.value)}
                    placeholder="Type your name (e.g. Chloe Kelly)"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/15 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors shadow-lg shadow-[#9B1FE8]/25"
              >
                Continue with My Name
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGuestNameForm(false);
                  setLocalError(null);
                }}
                className="w-full py-2.5 rounded-full bg-white/6 hover:bg-white/12 text-xs font-medium text-white/75 transition-colors"
              >
                Back to Login / Sign up
              </button>
            </form>
          ) : imchatRedirectState ? (
            <div className="rounded-2xl bg-[#1A1426] border border-[#9B1FE8]/45 p-5 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#9B1FE8]/25 text-[#E040FB] flex items-center justify-center mx-auto">
                <UserPlus className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-white">
                  Welcome to imchat, {imchatRedirectState.username}
                </h2>
                <p className="text-xs text-white/70">
                  Your sign-up from imchat is ready. Open your imchat.im profile page below:
                </p>
              </div>
              <a
                href={imchatRedirectState.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Go to imchat.im Profile</span>
                <ExternalLink className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => {
                  if (onCloseAfterSignup) onCloseAfterSignup();
                }}
                className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/85"
              >
                Stay in imchat reels
              </button>
            </div>
          ) : authTab === 'login' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={isSigningIn || submitting}
                onClick={onSignInWithGoogle}
                className="w-full min-h-[46px] px-5 py-3 rounded-2xl bg-[#1E1E28] hover:bg-[#272734] border border-white/12 text-white text-sm font-semibold flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                <span>{isSigningIn ? 'Signing in...' : 'Continue with Google'}</span>
              </button>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] text-white/45">or log in with imchat account</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-3">
                <div className="relative">
                  <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="Email or @username"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/10 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/10 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || isSigningIn}
                  className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors shadow-lg shadow-[#9B1FE8]/25 disabled:opacity-60"
                >
                  {submitting ? 'Logging in...' : 'Log in to Reel Profile'}
                </button>
              </form>

              <p className="text-[11px] text-center text-white/50">
                Logging in from imchat reels takes you directly to your reel profile page.
              </p>
            </div>
          ) : authTab === 'signup' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSignupSubmit('imchat_app');
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-2.5">
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={signupName}
                    onChange={(e) => setSignupName(e.target.value)}
                    placeholder="Display name"
                    className="w-full pl-10 pr-3 py-2.5 rounded-2xl bg-[#0D0D12] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={signupUsername}
                  onChange={(e) => setSignupUsername(e.target.value)}
                  placeholder="@username"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#0D0D12] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <div className="relative">
                <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  maxLength={200}
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#0D0D12] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Create password (6+ chars)"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#0D0D12] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <input
                type="url"
                value={signupAvatar}
                onChange={(e) => setSignupAvatar(e.target.value)}
                placeholder="imchat Avatar Image URL (optional)"
                className="w-full px-3.5 py-2.5 rounded-2xl bg-[#0D0D12] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
              />

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] px-5 py-2.5 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <span>{submitting ? 'Creating account...' : 'Sign up with imchat.im'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSignupSubmit('imchat_reels')}
                  className="w-full min-h-[42px] px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  Sign up &amp; open my imchat reels profile
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEmbedMode('login')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                      embedMode === 'login' ? 'bg-[#9B1FE8] text-white' : 'bg-white/10 text-white/70'
                    }`}
                  >
                    imchat Login
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmbedMode('signup')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                      embedMode === 'signup' ? 'bg-[#9B1FE8] text-white' : 'bg-white/10 text-white/70'
                    }`}
                  >
                    imchat Sign up
                  </button>
                </div>

                <a
                  href={buildImchatEmbeddedAuthUrl(embedMode)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1"
                >
                  <span>Open full page</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="rounded-2xl overflow-hidden border border-white/10 bg-[#0D0D12] h-72 relative">
                <iframe
                  title={`imchat.im ${embedMode}`}
                  src={buildImchatEmbeddedAuthUrl(embedMode)}
                  className="w-full h-full border-0 bg-white"
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                />
              </div>

              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#0D0D12] border border-white/10 px-3.5 py-2.5 text-[11px] text-white/70">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Globe className="w-3.5 h-3.5 text-[#D946EF] shrink-0" />
                  <span>Connected imchat AI Studio app</span>
                </span>
                <a
                  href={IMCHAT_AISTUDIO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#E040FB] font-semibold hover:underline shrink-0 inline-flex items-center gap-1"
                >
                  <span>Open</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          {!showGuestNameForm && !imchatRedirectState && (
            <button
              type="button"
              onClick={handleRequestGuestAccess}
              className="w-full py-2.5 rounded-full bg-white/6 hover:bg-white/12 text-xs font-medium text-white/75 transition-colors"
            >
              Continue as Guest (Enter Your Name)
            </button>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/8 bg-[#101016] flex items-center justify-center gap-2 text-[11px] text-white/50">
          <ShieldCheck className="w-3.5 h-3.5 text-[#B656F5] shrink-0" />
          <span>Protected by reCAPTCHA Enterprise · Firebase &amp; imchat.im</span>
        </div>
      </div>
    </div>
  );
};
