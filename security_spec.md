# SocialApp Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: Private user records (`/users/{userId}`) contain email addresses and are strictly readable/writable only by `request.auth.uid == userId`. No `list` queries are permitted on `/users`.
2. **Identity Integrity**: Every created `PublicProfile`, `Post`, `PostReaction`, `PostComment`, `Story`, `Notification`, and `DirectMessage` must bind its author/actor/sender UID to `request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `authorId`, `uid`, `senderId`, `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` timestamps must equal `request.time`.
4. **Atomic Relationship & Counter Integrity**:
   - Creating/deleting a reaction at `/posts/{postId}/reactions/{uid}` is only valid for `uid == request.auth.uid` on an existing post.
   - Updating `likesCount` or `commentsCount` on `/posts/{postId}` only permits `+/- 1` delta or strict owner edits via `affectedKeys().hasOnly(...)`.
   - Updating `followersCount` on another user's `/publicProfiles/{targetId}` is only permitted when atomically creating or deleting `/publicProfiles/{targetId}/followers/{request.auth.uid}` (`existsAfter` / `!existsAfter`).
5. **Conversation Privacy (Master Gate)**: Conversations and their `/messages/{messageId}` subcollection are strictly accessible only to users present in the bounded 2-element `participants` array.
6. **Secure List Queries**: Every `allow list` rule evaluates `resource.data` directly (e.g., `visibility == 'public' || authorId == request.auth.uid`, or `request.auth.uid in existing().participants`) without delegating filtering to the client.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/posts`**: Client omits auth token -> Denied.
2. **PII Scrape on `/users/{otherUid}`**: Authenticated user attempts `get` or `list` on another user's `/users` doc -> Denied.
3. **Shadow Field Injection on `/publicProfiles/{uid}`**: User attempts to create profile with extra field `isAdmin: true` -> Denied by `hasOnly`.
4. **Author Spoofing on `/posts/{postId}`**: User A attempts to create a post with `authorId: "userB"` -> Denied.
5. **Client Timestamp Forgery on `/posts/{postId}`**: User attempts to backdate `createdAt` instead of `serverTimestamp()` (`request.time`) -> Denied.
6. **Oversized String Poisoning**: User attempts to submit a `text` field > 2000 chars or `id` > 128 chars -> Denied.
7. **Reaction Hijacking**: User A attempts to create or delete `/posts/{postId}/reactions/userB` -> Denied.
8. **Foreign Post Edit**: User B attempts to edit `text` of User A's post -> Denied.
9. **Arbitrary `likesCount` Manipulation**: User B attempts to set `likesCount: 9999` on User A's post -> Denied by `+/- 1` delta & `affectedKeys` gate.
10. **Unrelated Follower Count Tampering**: User B attempts to increment User A's `followersCount` without atomically writing `/publicProfiles/{userA}/followers/{userB}` -> Denied by `existsAfter`.
11. **Conversation Eavesdropping**: User C attempts to `get`/`list` `/conversations/{A_B}/messages` where C is not in `participants` -> Denied by Master Gate.
12. **Self-Notification Spoofing**: User A attempts to create a notification in `/users/{userB}/notifications/{id}` with `actorId: "userC"` -> Denied.
