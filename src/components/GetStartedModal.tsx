import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Lock,
  Mail,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { apiUrl, parseJsonResponse } from '../lib/api';
import {
  IMCHAT_AISTUDIO_URL,
  buildImchatEmbeddedAuthUrl,
  buildImchatProfileUrl,
} from '../lib/imchat';
import { RECAPTCHA_SITE_KEY, executeRecaptcha } from '../lib/recaptcha';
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
  onOpenMessages?: () => void;
  onCloseAfterSignup?: () => void;
  currentUserName?: string;
  onContinueSignedIn?: () => void;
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
  onOpenMessages,
  onCloseAfterSignup,
  currentUserName,
  onContinueSignedIn,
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

  const [recaptchaTokenPreview, setRecaptchaTokenPreview] = useState<string | null>(null);
  const [loadingRecaptchaToken, setLoadingRecaptchaToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'site' | 'token' | null>(null);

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

  const refreshRecaptchaToken = async () => {
    setLoadingRecaptchaToken(true);
    try {
      const token = await executeRecaptcha('imchat_signup');
      setRecaptchaTokenPreview(token);
      return token;
    } finally {
      setLoadingRecaptchaToken(false);
    }
  };

  useEffect(() => {
    if (authTab === 'signup' && !recaptchaTokenPreview && !loadingRecaptchaToken) {
      void refreshRecaptchaToken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authTab]);

  const handleCopyRecaptchaValue = (kind: 'site' | 'token', value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(kind);
    window.setTimeout(() => setCopiedKey((prev) => (prev === kind ? null : prev)), 1500);
  };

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
      const res = await fetch(apiUrl('/api/imchat/auth'), {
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
      const data = await parseJsonResponse<{
        token?: string;
        user?: ImchatSessionUser;
        redirectTarget?: 'reel_profile' | 'imchat_profile';
        imchatProfileUrl?: string;
        error?: string;
      }>(
        res,
        'The imchat login API is not available on this host yet. Use "Continue with Google" or configure VITE_API_BASE_URL to point to your backend server.'
      );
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
      const recaptchaToken = (await refreshRecaptchaToken()) || recaptchaTokenPreview;
      const res = await fetch(apiUrl('/api/imchat/auth'), {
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
      const data = await parseJsonResponse<{
        token?: string;
        user?: ImchatSessionUser;
        redirectTarget?: 'reel_profile' | 'imchat_profile';
        imchatProfileUrl?: string;
        error?: string;
      }>(
        res,
        'The imchat sign-up API is not available on this host yet. Use "Continue with Google" or configure VITE_API_BASE_URL to point to your backend server.'
      );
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
              {showGuestNameForm
                ? 'Guest Identification'
                : authTab === 'signup'
                  ? 'Sign up'
                  : 'Sign in'}
            </h1>
            {showGuestNameForm && (
              <p className="text-xs text-white/70 mt-0.5">
                Type your name to continue — guests are identified by name
              </p>
            )}
          </div>
        </div>

        {/* Mode Switcher: Sign in | Sign up */}
        {!showGuestNameForm && authTab !== 'embed' && (
          <div className="px-5 pt-2 pb-3 border-b border-white/10 bg-[#14141B]">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0D0D12] border border-white/10">
              {(
                [
                  { id: 'login', label: 'Sign in' },
                  { id: 'signup', label: 'Sign up' },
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
              {currentUserName && onContinueSignedIn && (
                <button
                  type="button"
                  onClick={onContinueSignedIn}
                  className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#9B1FE8]/25"
                >
                  <span>Continue as {currentUserName}</span>
                </button>
              )}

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

              <button
                type="button"
                disabled={isSigningIn || submitting}
                onClick={() => {
                  setLocalError(null);
                  setEmbedMode('login');
                  setAuthTab('embed');
                }}
                className="w-full min-h-[46px] px-5 py-3 rounded-2xl bg-[#9B1FE8]/15 hover:bg-[#9B1FE8]/25 border border-[#9B1FE8]/45 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
              >
                <MessageSquareText className="w-4 h-4 text-[#E040FB] shrink-0" />
                <span>Sign in with imchat</span>
              </button>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] text-white/45">or sign in with email</span>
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
                  {submitting ? 'Signing in...' : 'Sign in'}
                </button>
              </form>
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

              {/* reCAPTCHA Enterprise Banner (shown ONLY in Sign up form) */}
              <div className="rounded-2xl bg-[#0D0D12] border border-white/12 p-3 space-y-2.5 shadow-inner">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0 shadow-sm"
                    >
                      <svg viewBox="0 0 24 24" className="w-5 h-5">
                        <path
                          fill="#4285F4"
                          d="M12 2a10 10 0 0 1 8.48 4.7l-2.85 2.02A6.5 6.5 0 0 0 5.5 12H2A10 10 0 0 1 12 2z"
                        />
                        <path
                          fill="#1C3AA9"
                          d="M22 12a10 10 0 0 1-10 10 10 10 0 0 1-8.48-4.7l2.85-2.02A6.5 6.5 0 0 0 18.5 12H22z"
                        />
                        <path fill="#4285F4" d="M21 5v6h-6l2.3-2.3L21 5z" />
                        <path fill="#ABABAB" d="M3 19v-6h6l-2.3 2.3L3 19z" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">
                        Protected by reCAPTCHA Enterprise
                      </p>
                      <p className="text-[10px] text-white/50 truncate">
                        <a
                          href="https://policies.google.com/privacy"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-white/80 underline"
                        >
                          Privacy
                        </a>{' '}
                        ·{' '}
                        <a
                          href="https://policies.google.com/terms"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-white/80 underline"
                        >
                          Terms
                        </a>{' '}
                        ·{' '}
                        <span className={recaptchaTokenPreview ? 'text-emerald-400' : 'text-amber-300'}>
                          {loadingRecaptchaToken
                            ? 'Checking...'
                            : recaptchaTokenPreview
                              ? 'Verified'
                              : 'Ready'}
                        </span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loadingRecaptchaToken}
                    onClick={() => void refreshRecaptchaToken()}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-white inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3 h-3 text-[#D946EF] ${loadingRecaptchaToken ? 'animate-spin' : ''}`}
                    />
                    <span>{loadingRecaptchaToken ? '...' : 'Refresh'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 rounded-xl bg-[#14141B] border border-white/10 px-2.5 py-1.5">
                  <span className="text-[9px] uppercase tracking-wider text-white/45 shrink-0">
                    Key
                  </span>
                  <code className="flex-1 min-w-0 text-[10px] text-[#E9A8FF] truncate font-mono">
                    {RECAPTCHA_SITE_KEY}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopyRecaptchaValue('site', RECAPTCHA_SITE_KEY)}
                    aria-label="Copy reCAPTCHA site key"
                    className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedKey === 'site' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onOpenMessages?.()}
                  className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#9B1FE8]/25"
                >
                  <MessageSquareText className="w-4 h-4" />
                  <span>Message</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setLocalError(null);
                  }}
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign in</span>
                </button>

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

          {!showGuestNameForm && !imchatRedirectState && authTab !== 'signup' && (
            <button
              type="button"
              onClick={handleRequestGuestAccess}
              className="w-full py-2.5 rounded-full bg-white/6 hover:bg-white/12 text-xs font-medium text-white/75 transition-colors"
            >
              Continue as Guest (Enter Your Name)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
