import assert from 'node:assert/strict';

/**
 * Phase 0: Dirty Dozen Security Test Specification
 * Verifies adversarial payloads violate the users/{USER_UID}, usernames/{username},
 * reels/{REEL_ID}, admins/{uid}, and malware_scans/{scanId} rules invariants.
 */
interface TestCase {
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'ALLOW' | 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
  reason: string;
}

export const dirtyDozenTests: TestCase[] = [
  {
    name: '1. User Shadow Field Injection',
    collection: 'users/{uid}',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'user_1',
      username: '@bob',
      usernameLower: 'bob',
      displayName: 'Bob',
      profileImage: '',
      bio: '',
      category: 'Music',
      isPublic: true,
      followersCount: 0,
      followingCount: 0,
      likesCount: 0,
      isAdmin: true,
    },
    reason: 'hasOnly() rejects extra shadow field isAdmin.',
  },
  {
    name: '2. PII Cross-User Read',
    collection: 'users/victim/private/settings',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'isOwner(userId) restricts private settings strictly to owner.',
  },
  {
    name: '3. Author Spoofing on Reel Create',
    collection: 'reels/reel_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { reelId: 'reel_1', userId: 'victim_uid' },
    reason: 'incoming().userId == request.auth.uid blocks spoofing for non-admins.',
  },
  {
    name: '4. Timestamp Forgery',
    collection: 'reels/reel_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    reason: 'incoming().createdAt == request.time blocks forged timestamps.',
  },
  {
    name: '5. Path ID Poisoning',
    collection: 'reels/bad$id!with*chars',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId(reelId) enforces ^[a-zA-Z0-9_\\-]+$ and <= 128 chars.',
  },
  {
    name: '6. Unverified Email Write & Admin Escalation Spoof',
    collection: 'admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isAdmin() requires email_verified == true and verified admin membership.',
  },
  {
    name: '7. Orphan Comment Creation',
    collection: 'reels/non_existent/comments/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Master Gate exists(/reels/$(reelId)) blocks orphaned comments.',
  },
  {
    name: '8. Username Mutability / Orphan Username Reservation',
    collection: 'usernames/stolen_handle',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'victim_uid', username: '@stolen_handle' },
    reason: 'getAfter(/users/$(request.auth.uid)).data.usernameLower == username and uid == request.auth.uid enforce atomic pairing.',
  },
  {
    name: '9. Follow Impersonation',
    collection: 'follows/victim_creator1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { followerId: 'victim', targetId: 'creator1' },
    reason: 'data.followerId == request.auth.uid blocks impersonation.',
  },
  {
    name: '10. Blanket List Scraping on Private Reels',
    collection: 'reels',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'visibility == public || userId == request.auth.uid || isAdmin() blocks non-admin scraping of private reels.',
  },
  {
    name: '11. Value Poisoning on Profile Update',
    collection: 'users/user_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { displayName: 'x'.repeat(500) },
    reason: 'isValidUserProfile(incoming(), userId) enforces displayName.size() <= 60 and immutable username.',
  },
  {
    name: '12. Invalid Visibility Enum on Reel',
    collection: 'reels/reel_3',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { visibility: 'unlisted_bypass' },
    reason: 'isValidReel enforces visibility in [public, followers, private].',
  },
];

assert.equal(dirtyDozenTests.length, 12);
assert.ok(dirtyDozenTests.every((t) => t.expected === 'PERMISSION_DENIED'));
