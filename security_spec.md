# Firestore & Storage Security Specification

## 1. Data Invariants
1. **Identity & Ownership**: A `UserProfile` (`users/{USER_UID}`), `UsernameReservation` (`usernames/{username}`), `PrivateUserSettings`, `Reel` (`reels/{REEL_ID}`), `ReelComment`, `FollowRelation`, `ReelLike`, `SavedReel`, or `WeedchatShare` can only be created when `request.auth != null`, `request.auth.token.email_verified == true`, and the document's owner field (`uid`, `userId`, `followerId`, `senderId`) matches `request.auth.uid` (unless an explicit verified `isAdmin()` action is uploading a creator profile or moderating reels).
2. **Atomic Username Uniqueness**: Creating `/users/{userId}` requires `getAfter(/databases/$(database)/documents/usernames/$(incoming().usernameLower)).data.uid == userId`, and creating `/usernames/{username}` requires `getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.usernameLower == username`, executed atomically in a single `writeBatch`. Regular owners cannot mutate `username` or `usernameLower` once set.
3. **Admin RBAC (`isAdmin()`)**: Restricted strictly to `request.auth.token.email_verified == true` AND either `admins/{request.auth.uid}` existence or verified admin bootstrap email `MobilePhonesky987@gmail.com`. Admins can delete malicious/moderated `reels/{reelId}`, upload/manage creator profiles in `users/{userId}` + `usernames/{username}`, and log `malware_scans/{scanId}`.
4. **PII Isolation**: Private user data (`email`, `weedchatAppUrl`, `weedchatChannel`, `weedchatHandle`) resides strictly in `/users/{userId}/private/{docId}` and is readable/writable ONLY by `request.auth.uid == userId`. Public profiles in `/users/{userId}` contain zero PII.
5. **Master Gate Relational Integrity**: A `ReelComment` in `/reels/{reelId}/comments/{commentId}` cannot exist unless parent `/reels/{reelId}` exists and has `visibility == 'public'` or `userId == request.auth.uid`, and `incoming().reelId == reelId`.
6. **Immutable Fields & Temporal Integrity**: `createdAt`, `uid`, `userId`, `followerId`, `senderId`, and `reelId` are immutable once created. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
7. **No Shadow Fields or Resource Exhaustion**: Every collection strictly enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, `isValidId()` on path IDs, and `.size()` bounds on every string.
8. **Query Enforcer**: Every `allow list` rule evaluates `resource.data` directly (e.g., `resource.data.visibility == 'public' || resource.data.userId == request.auth.uid`) and never relies on client-side filtering alone.
9. **Firebase Storage Path Enforcement (`storage.rules`)**: Media uploads under `/reels/{userId}/{reelId}/{fileName}` allow write only when `request.auth != null` and `request.auth.uid == userId` (or verified admin), `fileName` is `video.mp4` or `thumbnail.jpg`, and file size is `<= 50MB`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Profile Shadow Field Injection (`users`)**: Authenticated user attempts `create` in `/users/{uid}` with extra `isAdmin: true` -> MUST FAIL (`hasOnly` rejects `isAdmin`).
2. **PII Cross-User Read (`/users/victim/private/settings`)**: Authenticated user `attacker` attempts `get` on `/users/victim/private/settings` -> MUST FAIL (`userId == request.auth.uid` blocks).
3. **Author Spoofing (`reels`)**: Non-admin user `attacker` attempts `create` in `/reels/r1` with `userId: "victim"` -> MUST FAIL (`userId == request.auth.uid` blocks).
4. **Timestamp Forgery (`reels`)**: Authenticated user attempts `create` in `/reels/r1` with `createdAt: Timestamp(2020-01-01)` -> MUST FAIL (`createdAt == request.time` blocks).
5. **Path ID Poisoning (`reels`)**: Authenticated user attempts `create` at `/reels/bad$id!with*chars` -> MUST FAIL (`isValidId(reelId)` blocks).
6. **Unverified Email Admin Spoof (`admins`)**: Authenticated user with `email_verified: false` attempts `create` in `/admins/attacker_uid` -> MUST FAIL (`email_verified == true` blocks).
7. **Orphan Comment (`reels/{reelId}/comments`)**: User attempts `create` comment under non-existent `/reels/missing_reel/comments/c1` -> MUST FAIL (`exists(/databases/$(database)/documents/reels/$(reelId))` blocks).
8. **Orphan Username Reservation (`usernames`)**: User attempts `create` in `/usernames/stolen_handle` without atomic `users/{uid}` pairing -> MUST FAIL (`getAfter` and `uid == request.auth.uid` block).
9. **Follow Impersonation (`follows`)**: User `attacker` attempts `create` in `/follows/victim_creator1` with `followerId: "victim"` -> MUST FAIL (`followerId == request.auth.uid` blocks).
10. **Blanket List Scraping (`reels`)**: Non-admin `attacker` runs `list` on `/reels` attempting to read private reels -> MUST FAIL (`visibility == 'public' || userId == request.auth.uid || isAdmin()` blocks).
11. **Value Poisoning (`users` update)**: Owner attempts `update` with `displayName` exceeding 60 characters or mutated `username` -> MUST FAIL (`isValidUserProfile` and `incoming().username == existing().username` block).
12. **Invalid Visibility Enum (`reels`)**: User attempts `create` in `/reels/r3` with `visibility: "unlisted_bypass"` -> MUST FAIL (enum check blocks).
