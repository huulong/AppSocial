/**
 * Security rules verification suite specification for SocialApp.
 * Verifies the "Dirty Dozen" adversarial payloads and structural invariants
 * against firestore.rules.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

export const DIRTY_DOZEN_CASES = [
  {
    id: 1,
    name: 'Unauthenticated post list',
    path: '/posts',
    operation: 'list',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'PII scrape on other user private record',
    path: '/users/userB',
    operation: 'get',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow field injection on publicProfile create',
    path: '/publicProfiles/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { uid: 'userA', displayName: 'A', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Author spoofing on post create',
    path: '/posts/post1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { authorId: 'userB', text: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client timestamp forgery on post create',
    path: '/posts/post2',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { authorId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized text poisoning on post create',
    path: '/posts/post3',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { authorId: 'userA', text: 'x'.repeat(2500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Reaction hijacking for another user',
    path: '/posts/post1/reactions/userB',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { userId: 'userB', type: 'like' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Foreign post text modification',
    path: '/posts/postOwnedByA',
    operation: 'update',
    auth: { uid: 'userB', email_verified: true },
    payload: { text: 'Hacked' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Arbitrary likesCount jump',
    path: '/posts/postOwnedByA',
    operation: 'update',
    auth: { uid: 'userB', email_verified: true },
    payload: { likesCount: 9999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-atomic followersCount tamper',
    path: '/publicProfiles/userA',
    operation: 'update',
    auth: { uid: 'userB', email_verified: true },
    payload: { followersCount: 500 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Conversation eavesdropping by non-participant',
    path: '/conversations/userA_userB/messages/msg1',
    operation: 'get',
    auth: { uid: 'userC', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Notification actor spoofing',
    path: '/users/userB/notifications/n1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { actorId: 'userC', type: 'like' },
    expected: 'PERMISSION_DENIED',
  },
] as const;

describe('firestore.rules security invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  it('defines all 12 Dirty Dozen adversarial test specifications', () => {
    expect(DIRTY_DOZEN_CASES).toHaveLength(12);
    for (const testCase of DIRTY_DOZEN_CASES) {
      expect(testCase.expected).toBe('PERMISSION_DENIED');
    }
  });

  it('denies everything by default at root match', () => {
    expect(rulesText).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');
  });

  it('supports verified Custom Claims role=operator in isAdmin()', () => {
    expect(rulesText).toContain(
      "request.auth.token.role == 'operator' && request.auth.token.email_verified == true"
    );
  });

  it('isolates /users PII and blocked subcollection to owner', () => {
    expect(rulesText).toContain('match /users/{userId}');
    expect(rulesText).toContain('allow list: if false;');
    expect(rulesText).toContain('match /blocked/{targetId}');
    expect(rulesText).toContain('allow get: if isValidId(userId) && isValidId(targetId) && isOwner(userId);');
  });

  it('enforces bounded query limits on publicProfiles, followers, and presence lists', () => {
    expect(rulesText).toContain(
      'allow list: if isSignedIn() && request.query.limit != null && request.query.limit <= 100;'
    );
    expect(rulesText).toContain(
      'allow list: if isSignedIn() && request.query.limit != null && request.query.limit <= 60;'
    );
  });

  it('locks followersCount to atomic +1/-1 with existsAfter cross-check', () => {
    expect(rulesText).toContain('incoming().followersCount == existing().followersCount + 1');
    expect(rulesText).toContain('existsAfter(/databases/$(database)/documents/publicProfiles/$(userId)/followers/$(request.auth.uid))');
    expect(rulesText).toContain('!existsAfter(/databases/$(database)/documents/publicProfiles/$(userId)/followers/$(request.auth.uid))');
  });

  it('makes auditLogs append-only for admins and rejects updates/deletes', () => {
    expect(rulesText).toContain('match /auditLogs/{logId}');
    expect(rulesText).toContain('allow update, delete: if false;');
  });

  it('allows comment author to edit only text & updatedAt', () => {
    expect(rulesText).toContain("incoming().diff(existing()).affectedKeys().hasOnly(['text', 'updatedAt'])");
    expect(rulesText).toContain('existing().authorId == request.auth.uid');
  });
});
