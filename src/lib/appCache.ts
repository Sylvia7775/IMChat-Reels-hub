/**
 * Silent background client state cache & session preference helper.
 * Keeps user preferences, feed state, interactions, and non-sensitive profile
 * metadata warm across visits without requiring repeated logins or extra reads.
 * Never stores passwords or raw auth bearer tokens.
 */

const APP_CACHE_KEY = '__imr_bg_state_v1';
const APP_CACHE_ENABLED_KEY = '__imr_bg_enabled_v1';

export interface BackgroundActivityEntry {
  kind: 'view' | 'like' | 'save' | 'follow' | 'comment' | 'tab' | 'auth';
  targetId?: string;
  at: number;
}

export interface BackgroundAppState {
  enabled: boolean;
  lastTab: string;
  lastFeedFilter: 'trending' | 'live' | 'following';
  lastReelId: string | null;
  likedIds: string[];
  savedIds: string[];
  followedIds: string[];
  lastSignedInUid: string | null;
  lastSignedInName: string | null;
  lastSignedInHandle: string | null;
  lastVisitedAt: number;
  activityCount: number;
  recentEvents: BackgroundActivityEntry[];
}

const DEFAULT_STATE: BackgroundAppState = {
  enabled: true,
  lastTab: 'home',
  lastFeedFilter: 'trending',
  lastReelId: null,
  likedIds: [],
  savedIds: [],
  followedIds: [],
  lastSignedInUid: null,
  lastSignedInName: null,
  lastSignedInHandle: null,
  lastVisitedAt: 0,
  activityCount: 0,
  recentEvents: [],
};

export function isAppCacheEnabled(): boolean {
  try {
    const raw = localStorage.getItem(APP_CACHE_ENABLED_KEY);
    if (raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setAppCacheEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(APP_CACHE_ENABLED_KEY, enabled ? '1' : '0');
    if (!enabled) {
      localStorage.removeItem(APP_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadBackgroundAppState(): BackgroundAppState {
  const enabled = isAppCacheEnabled();
  if (!enabled) {
    return { ...DEFAULT_STATE, enabled: false };
  }
  try {
    const raw = localStorage.getItem(APP_CACHE_KEY);
    if (!raw) {
      return { ...DEFAULT_STATE, enabled: true };
    }
    const parsed = JSON.parse(raw) as Partial<BackgroundAppState>;
    return {
      enabled: true,
      lastTab: typeof parsed.lastTab === 'string' ? parsed.lastTab : 'home',
      lastFeedFilter:
        parsed.lastFeedFilter === 'live' || parsed.lastFeedFilter === 'following'
          ? parsed.lastFeedFilter
          : 'trending',
      lastReelId: typeof parsed.lastReelId === 'string' ? parsed.lastReelId : null,
      likedIds: Array.isArray(parsed.likedIds)
        ? parsed.likedIds.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      savedIds: Array.isArray(parsed.savedIds)
        ? parsed.savedIds.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      followedIds: Array.isArray(parsed.followedIds)
        ? parsed.followedIds.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      lastSignedInUid:
        typeof parsed.lastSignedInUid === 'string' ? parsed.lastSignedInUid : null,
      lastSignedInName:
        typeof parsed.lastSignedInName === 'string' ? parsed.lastSignedInName : null,
      lastSignedInHandle:
        typeof parsed.lastSignedInHandle === 'string' ? parsed.lastSignedInHandle : null,
      lastVisitedAt: typeof parsed.lastVisitedAt === 'number' ? parsed.lastVisitedAt : 0,
      activityCount: typeof parsed.activityCount === 'number' ? parsed.activityCount : 0,
      recentEvents: Array.isArray(parsed.recentEvents)
        ? parsed.recentEvents.slice(-25)
        : [],
    };
  } catch {
    return { ...DEFAULT_STATE, enabled: true };
  }
}

export function saveBackgroundAppState(patch: Partial<BackgroundAppState>): void {
  if (!isAppCacheEnabled()) return;
  try {
    const current = loadBackgroundAppState();
    const next: BackgroundAppState = {
      ...current,
      ...patch,
      enabled: true,
      lastVisitedAt: Date.now(),
    };
    localStorage.setItem(APP_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function recordBackgroundActivity(
  kind: BackgroundActivityEntry['kind'],
  targetId?: string
): void {
  if (!isAppCacheEnabled()) return;
  try {
    const current = loadBackgroundAppState();
    const nextEvents: BackgroundActivityEntry[] = [
      ...current.recentEvents,
      { kind, targetId: targetId?.slice(0, 80), at: Date.now() },
    ].slice(-25);
    saveBackgroundAppState({
      activityCount: current.activityCount + 1,
      recentEvents: nextEvents,
    });
  } catch {
    // ignore storage errors
  }
}

export function clearBackgroundAppState(): void {
  try {
    localStorage.removeItem(APP_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}
