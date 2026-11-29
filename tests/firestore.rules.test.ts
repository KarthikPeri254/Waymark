/**
 * Waymark Firestore Security Rules Verification Specification
 * Covers all 12 "Dirty Dozen" adversarial payloads and valid owner flows.
 * Designed for execution against the Firebase Firestore Rules Emulator
 * (`@firebase/rules-unit-testing`).
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-user IDOR read on victim journal entry',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'get',
    path: 'users/victim_uid/entries/entry_01',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Owner spoofing on entry create',
    actorUid: 'attacker_uid',
    emailVerified: true,
    operation: 'create',
    path: 'users/attacker_uid/entries/entry_02',
    payload: { ownerId: 'victim_uid', title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email blocked from creating entries',
    actorUid: 'owner_uid',
    emailVerified: false,
    operation: 'create',
    path: 'users/owner_uid/entries/entry_03',
    payload: { ownerId: 'owner_uid', title: 'Unverified' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow/ghost field injection (isPublic: true)',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'update',
    path: 'users/owner_uid/entries/entry_01',
    payload: { title: 'Updated', isPublic: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Forged createdAt/updatedAt timestamp',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'create',
    path: 'users/owner_uid/entries/entry_05',
    payload: { ownerId: 'owner_uid', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path ID poisoning with invalid characters',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'create',
    path: 'users/owner_uid/entries/invalid$id!with.dots',
    payload: { ownerId: 'owner_uid', title: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned entry creation without parent user profile',
    actorUid: 'orphan_uid',
    emailVerified: true,
    operation: 'create',
    path: 'users/orphan_uid/entries/entry_07',
    payload: { ownerId: 'orphan_uid', title: 'Orphaned' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value poisoning on consistencyScore out of range',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'update',
    path: 'users/owner_uid/entries/entry_01',
    payload: { consistencyScore: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Array exhaustion with > 8 tags',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'update',
    path: 'users/owner_uid/entries/entry_01',
    payload: { tags: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized thumbnail payload (> 160000 chars)',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'update',
    path: 'users/owner_uid/entries/entry_01',
    payload: { thumbnailDataUrl: 'a'.repeat(200000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'PII enumeration via list on /users',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'list',
    path: 'users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Invalid editConfig rotation & inverted trim bounds',
    actorUid: 'owner_uid',
    emailVerified: true,
    operation: 'update',
    path: 'users/owner_uid/entries/entry_01',
    payload: {
      editConfig: {
        trimStart: 30,
        trimEnd: 10,
        rotation: 45,
        filterPreset: 'invalid',
      },
    },
    expected: 'PERMISSION_DENIED',
  },
];
