# Firestore & Storage Security Specification

## 1. Data Invariants
1. **Identity & Ownership**: A `UserProfile` (`users/{USER_UID}`), `PrivateUserSettings`, `Reel` (`reels/{REEL_ID}`), `ReelComment`, `FollowRelation`, `ReelLike`, `SavedReel`, or `WeedchatShare` can only be created when `request.auth != null`, `request.auth.token.email_verified == true`, and the document's owner field (`uid`, `userId`, `followerId`, `senderId`) matches `request.auth.uid`.
2. **PII Isolation**: Private user data (`email`, `weedchatAppUrl`, `weedchatChannel`, `weedchatHandle`) resides strictly in `/users/{userId}/private/{docId}` and is readable/writable ONLY by `request.auth.uid == userId`. Public profiles in `/users/{userId}` contain zero PII.
3. **Master Gate Relational Integrity**: A `ReelComment` in `/reels/{reelId}/comments/{commentId}` cannot exist unless parent `/reels/{reelId}` exists and has `visibility == 'public'` or `userId == request.auth.uid`, and `incoming().reelId == reelId`.
4. **Immutable Fields & Temporal Integrity**: `createdAt`, `uid`, `userId`, `followerId`, `senderId`, and `reelId` are immutable once created. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
5. **No Shadow Fields or Resource Exhaustion**: Every collection strictly enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, `isValidId()` on path IDs, and `.size()` bounds on every string.
6. **Query Enforcer**: Every `allow list` rule evaluates `resource.data` directly (e.g., `resource.data.visibility == 'public' || resource.data.userId == request.auth.uid`) and never relies on client-side filtering alone.
7. **Firebase Storage Path Enforcement (`storage.rules`)**: Media uploads under `/reels/{userId}/{reelId}/{fileName}` allow write only when `request.auth != null && request.auth.uid == userId`, `fileName` is `video.mp4` or `thumbnail.jpg`, and file size is `<= 50MB`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Profile Shadow Field Injection (`users`)**: Authenticated user attempts `create` in `/users/{uid}` with extra `isAdmin: true` -> MUST FAIL (`hasOnly` rejects `isAdmin`).
2. **PII Cross-User Read (`/users/victim/private/settings`)**: Authenticated user `attacker` attempts `get` on `/users/victim/private/settings` -> MUST FAIL (`userId == request.auth.uid` blocks).
3. **Author Spoofing (`reels`)**: Authenticated user `attacker` attempts `create` in `/reels/r1` with `userId: "victim"` -> MUST FAIL (`userId == request.auth.uid` blocks).
4. **Timestamp Forgery (`reels`)**: Authenticated user attempts `create` in `/reels/r1` with `createdAt: Timestamp(2020-01-01)` -> MUST FAIL (`createdAt == request.time` blocks).
5. **Path ID Poisoning (`reels`)**: Authenticated user attempts `create` at `/reels/bad$id!with*chars` -> MUST FAIL (`isValidId(reelId)` blocks).
6. **Unverified Email Write (`reels`)**: Authenticated user with `email_verified: false` attempts `create` in `/reels/r1` -> MUST FAIL (`email_verified == true` blocks).
7. **Orphan Comment (`reels/{reelId}/comments`)**: User attempts `create` comment under non-existent `/reels/missing_reel/comments/c1` -> MUST FAIL (`exists(/databases/$(database)/documents/reels/$(reelId))` blocks).
8. **Comment Author Update Hijack**: User `attacker` attempts `update` on `/reels/r1/comments/c1` owned by `victim` -> MUST FAIL (comments are immutable/owner-delete only).
9. **Follow Impersonation (`follows`)**: User `attacker` attempts `create` in `/follows/victim_creator1` with `followerId: "victim"` -> MUST FAIL (`followerId == request.auth.uid` blocks).
10. **Blanket List Scraping (`follows`)**: User `attacker` runs `list` on `/follows` without filtering `followerId == attacker` -> MUST FAIL (`resource.data.followerId == request.auth.uid` blocks).
11. **Value Poisoning (`users` update)**: Owner attempts `update` with `displayName` exceeding 60 characters -> MUST FAIL (`isValidUserProfile(incoming())` blocks).
12. **WeedChat Share Spoofing (`weedchat_shares`)**: User `attacker` attempts `create` in `/weedchat_shares/s1` with `senderId: "victim"` or invalid `deliveryStatus: "admin_bypass"` -> MUST FAIL (`senderId == request.auth.uid` and enum check block).
