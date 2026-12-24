import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Lock,
  Mail,
  User as UserIcon,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { apiUrl, parseJsonResponse } from '../lib/api';
import { auth, db } from '../lib/firebase';
import { buildImchatProfileUrl, sanitizeMediaUrl } from '../lib/imchat';
import { executeRecaptcha } from '../lib/recaptcha';
import { normalizeUsernamePair } from '../lib/userService';
import { MediaThumb } from './MediaThumb';

const DEFAULT_SIGNUP_AVATAR = '/src/assets/images/creator_jenny_festival_1797511360912.jpg';

function getFirebaseAuthErrorMessage(error: unknown, mode: 'login' | 'signup'): string {
  const code = (error as { code?: string })?.code || '';
  const map: Record<string, string> = {
    'auth/email-already-in-use': 'Email address is already registered.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/weak-password': 'Password is too weak. Please use at least 6 characters.',
    'auth/network-request-failed': 'Network error. Please check your connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Please try again later.',
    'auth/operation-not-allowed':
      'Email registration is not enabled in Firebase Console yet. Enable Email/Password under Authentication → Sign-in method, or use "Continue with Google".',
    'auth/invalid-credential': 'Invalid email or password.',
    'auth/wrong-password': 'Incorrect password. Please try again.',
    'auth/user-not-found': 'No account found with this email address.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/unauthorized-domain': `This domain (${window.location.hostname || 'current domain'}) is not authorized in Firebase yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.`,
  };
  if (code && map[code]) return map[code];
  if (error instanceof Error && error.message) {
    const msg = error.message;
    for (const [k, v] of Object.entries(map)) {
      if (msg.includes(k)) return v;
    }
    return msg;
  }
  return mode === 'signup'
    ? 'Registration failed. Please try again.'
    : 'Sign in failed. Please try again.';
}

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
  onClose?: () => void;
  onOpenMessages?: () => void;
  onCloseAfterSignup?: () => void;
  currentUserName?: string;
  onContinueSignedIn?: () => void;
  initialGuestName?: string;
  initialTab?: 'login' | 'signup';
  forceGuestNamePrompt?: boolean;
  isSigningIn: boolean;
  errorMessage: string | null;
}

const RESERVED_GUEST_NAMES = new Set([
  'guest',
  '@guest',
  'guest creator',
  '@guest_creator',
  'anonymous',
]);

export const GetStartedModal: React.FC<GetStartedModalProps> = ({
  onSignInWithGoogle,
  onImchatAuthSuccess,
  onContinueGuest,
  onClose,
  onCloseAfterSignup,
  currentUserName,
  onContinueSignedIn,
  initialGuestName = '',
  initialTab = 'login',
  forceGuestNamePrompt = false,
  isSigningIn,
  errorMessage,
}) => {
  const [authTab, setAuthTab] = useState<'login' | 'signup'>(initialTab);
  const [showGuestNameForm, setShowGuestNameForm] = useState(forceGuestNamePrompt);
  const [guestNameInput, setGuestNameInput] = useState(initialGuestName);

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [signupName, setSignupName] = useState('');
  const [signupUsername, setSignupUsername] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [signupAvatar, setSignupAvatar] = useState('');
  const [signupAccountType, setSignupAccountType] = useState<'Personal User' | 'Content Creator'>(
    'Personal User'
  );

  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [imchatRedirectState, setImchatRedirectState] = useState<{
    username: string;
    profileUrl: string;
  } | null>(null);

  useEffect(() => {
    setAuthTab(initialTab);
  }, [initialTab]);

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

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setLocalError(null);
    setLocalSuccess(null);

    const identifier = loginIdentifier.trim();
    if (!identifier || !loginPassword) {
      setLocalError('Please enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      if (identifier.includes('@')) {
        const credential = await signInWithEmailAndPassword(auth, identifier, loginPassword);
        const fbUser = credential.user;
        const fallbackPair = normalizeUsernamePair(
          fbUser.displayName || fbUser.email?.split('@')[0] || 'creator',
          `user_${fbUser.uid.slice(0, 6)}`
        );
        let sessionUser: ImchatSessionUser = {
          uid: fbUser.uid,
          email: fbUser.email || identifier,
          username: fallbackPair.username,
          displayName: fbUser.displayName || fallbackPair.username.replace(/^@/, ''),
          profileImage: sanitizeMediaUrl(fbUser.photoURL) || DEFAULT_SIGNUP_AVATAR,
          bio: 'Sharing short clips and live moments on imchat.',
          category: 'Creator',
          signupSource: 'imchat_reels',
        };

        try {
          const snap = await getDoc(doc(db, 'users', fbUser.uid));
          if (snap.exists()) {
            const d = snap.data() as Record<string, unknown>;
            sessionUser = {
              ...sessionUser,
              username: String(d.username || sessionUser.username),
              displayName: String(d.displayName || sessionUser.displayName),
              profileImage:
                sanitizeMediaUrl(String(d.profileImage || '')) || sessionUser.profileImage,
              bio: String(d.bio || sessionUser.bio),
              category: String(d.category || sessionUser.category),
            };
          }
        } catch {
          // Proceed with Auth user info if Firestore read is temporarily unavailable
        }

        const token = await fbUser.getIdToken().catch(() => '');
        onImchatAuthSuccess({
          token,
          user: sessionUser,
          redirectTarget: 'reel_profile',
          imchatProfileUrl: buildImchatProfileUrl(sessionUser.username),
        });
        return;
      }

      // Username-based sign-in fallback when backend API is available
      const recaptchaToken = await executeRecaptcha('imchat_login').catch(() => null);
      const res = await fetch(apiUrl('/api/imchat/auth'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
          ...(recaptchaToken ? { 'X-Recaptcha-Token': recaptchaToken } : {}),
        },
        body: JSON.stringify({
          mode: 'login',
          email: '',
          username: identifier,
          password: loginPassword,
          recaptchaToken,
        }),
      });
      const data = await parseJsonResponse<{
        token?: string;
        user?: ImchatSessionUser;
        imchatProfileUrl?: string;
        error?: string;
      }>(res, 'Please sign in with your email address instead of your @username.');
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Please sign in with your email address.');
      }
      onImchatAuthSuccess({
        token: data.token,
        user: data.user,
        redirectTarget: 'reel_profile',
        imchatProfileUrl:
          data.imchatProfileUrl || buildImchatProfileUrl(data.user.username),
      });
    } catch (err) {
      setLocalError(getFirebaseAuthErrorMessage(err, 'login'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setLocalError(null);
    setLocalSuccess(null);

    const displayName = signupName.trim().slice(0, 60);
    const email = signupEmail.trim().slice(0, 200);
    const password = signupPassword;
    const confirmPassword = signupConfirmPassword;

    if (!displayName || !signupUsername.trim() || !email || !password) {
      setLocalError('Please complete all required fields.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must contain at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }

    const pair = normalizeUsernamePair(signupUsername, displayName || 'creator');
    const cleanAvatar = sanitizeMediaUrl(signupAvatar.trim()) || DEFAULT_SIGNUP_AVATAR;

    setSubmitting(true);
    try {
      // Create Firebase Auth account directly (works on both AI Studio and Vercel)
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      const fbUser = credential.user;

      await updateProfile(fbUser, {
        displayName,
        ...(cleanAvatar && !cleanAvatar.startsWith('/src/') && cleanAvatar.length <= 1000
          ? { photoURL: cleanAvatar }
          : {}),
      }).catch(() => {});

      // Resolve unique username reservation safely
      let chosenPair = pair;
      try {
        const takenSnap = await getDoc(doc(db, 'usernames', chosenPair.usernameLower));
        if (takenSnap.exists() && takenSnap.data()?.uid !== fbUser.uid) {
          chosenPair = normalizeUsernamePair(
            `${pair.usernameLower}_${fbUser.uid.slice(0, 4)}`,
            `user_${fbUser.uid.slice(0, 6)}`
          );
        }
      } catch {
        // Proceed with requested handle
      }

      // Atomically create Firestore public profile + username reservation
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', fbUser.uid), {
          uid: fbUser.uid,
          username: chosenPair.username,
          usernameLower: chosenPair.usernameLower,
          displayName,
          profileImage: cleanAvatar.slice(0, 1000),
          bio:
            signupAccountType === 'Content Creator'
              ? 'Content Creator sharing short clips and live moments on imchat.'
              : 'Member of the imchat community.',
          category: signupAccountType,
          isPublic: true,
          followersCount: 0,
          followingCount: 0,
          likesCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'usernames', chosenPair.usernameLower), {
          uid: fbUser.uid,
          username: chosenPair.username,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch {
        // Never block signup completion if Firestore quota is hit; account is created in Auth
      }

      // Send verification email quietly in the background without blocking onboarding
      void sendEmailVerification(fbUser).catch(() => {});

      const sessionUser: ImchatSessionUser = {
        uid: fbUser.uid,
        email: fbUser.email || email,
        username: chosenPair.username,
        displayName,
        profileImage: cleanAvatar,
        bio:
          signupAccountType === 'Content Creator'
            ? 'Content Creator sharing short clips and live moments on imchat.'
            : 'Member of the imchat community.',
        category: signupAccountType,
        signupSource: 'imchat_reels',
      };

      const token = await fbUser.getIdToken().catch(() => '');
      const targetProfileUrl = buildImchatProfileUrl(chosenPair.username);

      setLocalSuccess('Welcome to imchat! Account created successfully.');
      setSignupPassword('');
      setSignupConfirmPassword('');

      window.setTimeout(() => {
        onImchatAuthSuccess({
          token,
          user: sessionUser,
          redirectTarget: 'reel_profile',
          imchatProfileUrl: targetProfileUrl,
        });
      }, 600);
    } catch (err) {
      setLocalError(getFirebaseAuthErrorMessage(err, 'signup'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#09090D]/95 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
      <div className="relative w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-[440px] bg-[#14141B] sm:rounded-[32px] overflow-hidden border-0 sm:border sm:border-white/10 shadow-2xl flex flex-col">
        {/* Clean Atmospheric Header */}
        <div className="relative h-40 sm:h-44 shrink-0 overflow-hidden">
          <MediaThumb
            src="/src/assets/images/creator_jenny_festival_1797511360912.jpg"
            alt="imchat"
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
              } else if (onClose) {
                onClose();
              } else {
                setShowGuestNameForm(true);
              }
            }}
            aria-label={showGuestNameForm ? 'Back to sign in' : 'Back to Reels'}
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/75 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="absolute bottom-3.5 inset-x-5 text-center">
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              {showGuestNameForm
                ? 'Continue as Guest'
                : authTab === 'signup'
                  ? 'Create Account'
                  : 'Sign in'}
            </h1>
            {showGuestNameForm && (
              <p className="text-xs text-white/70 mt-0.5">
                Enter your display name to continue
              </p>
            )}
          </div>
        </div>

        {/* Mode Switcher: Sign in | Sign up */}
        {!showGuestNameForm && !imchatRedirectState && (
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
                  className={`py-2.5 rounded-xl text-xs font-semibold transition-colors ${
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
            <div className="rounded-2xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-xs text-red-200 text-center break-words leading-relaxed">
              {combinedError}
            </div>
          )}

          {localSuccess && (
            <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200 text-center break-words leading-relaxed">
              {localSuccess}
            </div>
          )}

          {showGuestNameForm ? (
            <form onSubmit={handleGuestSubmit} className="space-y-4">
              <div className="rounded-2xl bg-[#1A1426] border border-[#9B1FE8]/35 p-4 space-y-2 text-center">
                <div className="w-11 h-11 rounded-2xl bg-[#9B1FE8]/20 text-[#E040FB] flex items-center justify-center mx-auto">
                  <UserCheck className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-white">Your Name</p>
                <p className="text-xs text-white/65 leading-relaxed">
                  Enter your name below to personalize your guest profile.
                </p>
              </div>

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
                  placeholder="Full name"
                  className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/15 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold transition-colors shadow-lg shadow-[#9B1FE8]/25"
              >
                Continue
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowGuestNameForm(false);
                  setLocalError(null);
                }}
                className="w-full py-2.5 rounded-full bg-white/6 hover:bg-white/12 text-xs font-medium text-white/75 transition-colors"
              >
                Back to Sign in
              </button>
            </form>
          ) : imchatRedirectState ? (
            <div className="rounded-2xl bg-[#1A1426] border border-[#9B1FE8]/45 p-5 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#9B1FE8]/25 text-[#E040FB] flex items-center justify-center mx-auto">
                <UserPlus className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-white">
                  Welcome, {imchatRedirectState.username}
                </h2>
                <p className="text-xs text-white/70">
                  Your account is ready.
                </p>
              </div>
              <a
                href={imchatRedirectState.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>Open Profile</span>
                <ExternalLink className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => onCloseAfterSignup?.()}
                className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/85"
              >
                Stay in imchat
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
                    autoComplete="username"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="Email or @username"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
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

              <p className="text-center text-xs text-white/55 pt-1">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signup');
                    setLocalError(null);
                  }}
                  className="text-[#D946EF] font-semibold hover:underline"
                >
                  Sign up
                </button>
              </p>
            </div>
          ) : (
            <form onSubmit={handleSignupSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    maxLength={60}
                    autoComplete="name"
                    value={signupName}
                    onChange={(e) => setSignupName(e.target.value)}
                    placeholder="Full name"
                    className="w-full pl-10 pr-3 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                  />
                </div>
                <input
                  type="text"
                  required
                  maxLength={40}
                  autoComplete="username"
                  value={signupUsername}
                  onChange={(e) => setSignupUsername(e.target.value)}
                  placeholder="@username"
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <div className="relative">
                <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  maxLength={200}
                  autoComplete="email"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Create password (6+ characters)"
                  className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  value={signupConfirmPassword}
                  onChange={(e) => setSignupConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
                />
              </div>

              <input
                type="url"
                value={signupAvatar}
                onChange={(e) => setSignupAvatar(e.target.value)}
                placeholder="Avatar image URL (optional)"
                className="w-full px-3.5 py-3 rounded-2xl bg-[#0D0D12] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[#9B1FE8]"
              />

              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-white/55 px-1">
                  Account type
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0D0D12] border border-white/12">
                  {(['Personal User', 'Content Creator'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setSignupAccountType(type)}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        signupAccountType === type
                          ? 'bg-[#9B1FE8] text-white'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || isSigningIn}
                className="w-full min-h-[48px] px-5 py-3 rounded-full bg-[#9B1FE8] hover:bg-[#AD38F5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#9B1FE8]/25 disabled:opacity-60 mt-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>{submitting ? 'Creating account...' : 'Sign up'}</span>
              </button>

              <p className="text-center text-xs text-white/55 pt-1">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setLocalError(null);
                  }}
                  className="text-[#D946EF] font-semibold hover:underline"
                >
                  Sign in
                </button>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
