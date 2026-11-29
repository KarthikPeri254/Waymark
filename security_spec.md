# Waymark Security Specification & Threat Model

## 1. Data Invariants

1. **Strict Single-Owner Isolation**: Every user profile (`/users/{userId}`), video journal entry (`/users/{userId}/entries/{entryId}`), and journey place (`/users/{userId}/places/{placeId}`) is accessible strictly by the authenticated, email-verified user whose `request.auth.uid` matches `{userId}` and the document's `ownerId`/`uid`.
2. **Master Gate Parent Integrity**: No `entries` or `places` document may be created or updated unless the parent `/users/{userId}` document exists (`exists(...)`).
3. **Immutable Ownership & Creation Time**: `uid`, `ownerId`, and `createdAt` can never be mutated after creation. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **Action-Based Updates & Strict Keys**: No shadow/ghost fields are permitted on create or update. Updates are partitioned into explicit actions with `affectedKeys().hasOnly(...)` and always wrapped in `isValid[Entity](incoming(), userId)`.
5. **Local-Only Raw Media Privacy**: Raw video files remain strictly in the owner's browser IndexedDB scoped by `${ownerId}:${entryId}` and are never stored in public buckets or Firestore documents. Only a small compressed poster frame (`<= 160KB`) and edit metadata are persisted in Firestore.
6. **Zero Blanket Listing**: `/users` cannot be listed (`allow list: if false`). Subcollection `allow list` rules explicitly enforce `existing().ownerId == request.auth.uid` without `get()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Cross-User Read/Write (IDOR)**: Authenticated user `attacker_uid` attempts to `get`, `list`, `update`, or `delete` `/users/victim_uid/entries/entry_1`. Expected: `PERMISSION_DENIED`.
2. **Owner Spoofing on Create**: Authenticated user `attacker_uid` creates `/users/attacker_uid/entries/entry_1` with `{ ownerId: "victim_uid", ... }`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Bypass**: Authenticated user with `email_verified: false` attempts to create or read `/users/u1/entries/e1`. Expected: `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: Owner attempts to create or update an entry with an extra undeclared field `{ isAdmin: true }` or `{ isPublic: true }`. Expected: `PERMISSION_DENIED`.
5. **Immutable Timestamp Forgery**: Owner sends a client-forged `createdAt` or `updatedAt` timestamp not equal to `request.time`, or alters `createdAt` on update. Expected: `PERMISSION_DENIED`.
6. **Path Variable ID Poisoning**: Owner attempts to create `/users/u1/entries/../../../etc/passwd` or a 500-character ID string. Expected: `PERMISSION_DENIED`.
7. **Orphaned Subcollection Write**: Authenticated user attempts to create `/users/u1/entries/e1` before their parent `/users/u1` profile document exists. Expected: `PERMISSION_DENIED`.
8. **Value Poisoning on Allowed Update Key**: Owner updates `consistencyScore` to `99` or `"five"`, or sets `reflection` to a 20,000-character string. Expected: `PERMISSION_DENIED`.
9. **Array Exhaustion Attack**: Owner attempts to write 50 tags (`tags.size() > 8`) or 100 chapters (`chapters.size() > 20`) or non-string tag elements. Expected: `PERMISSION_DENIED`.
10. **Thumbnail / Payload Bloat Attack**: Owner attempts to store a 900KB base64 video or oversized thumbnail (`thumbnailDataUrl.size() > 160000`). Expected: `PERMISSION_DENIED`.
11. **PII Enumeration Attempt**: Authenticated user attempts `list` on `/users` or `get` on `/users/other_uid`. Expected: `PERMISSION_DENIED`.
12. **Edit Config Bounds Bypass**: Owner attempts to set `editConfig.trimEnd < editConfig.trimStart`, `editConfig.rotation: 45`, or `editConfig.filterPreset: "xss<script>"`. Expected: `PERMISSION_DENIED`.
