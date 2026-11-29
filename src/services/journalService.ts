import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { deleteVideoFromVault } from './videoVault';
import {
  clampNumber,
  sanitizeChapters,
  sanitizeDateString,
  sanitizeEditConfig,
  sanitizeTags,
  sanitizeThumbnailDataUrl,
  SCHEMA_LIMITS,
  type JournalEntry,
  type JourneyPlace,
  type MoodOption,
  type UserProfile,
  type VideoChapter,
  type VideoEditConfig,
} from '../types/journal';

export function generateSafeDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${randomPart}`.slice(0, 64);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const profilePayload = {
      uid: user.uid,
      displayName: (user.displayName || 'Journal Owner').trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
      email: (user.email || '').trim().slice(0, SCHEMA_LIMITS.EMAIL_MAX),
      dailyGoalLabel: 'Speak honestly for 2 minutes each day about progress and consistency.',
      weeklyTargetDays: 5,
      vaultLockEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, profilePayload);
    const createdSnap = await getDoc(ref);
    return (createdSnap.data() as UserProfile) || (profilePayload as unknown as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileSettings(
  uid: string,
  updates: {
    displayName?: string;
    dailyGoalLabel?: string;
    weeklyTargetDays?: number;
    vaultLockEnabled?: boolean;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof updates.displayName === 'string') {
    payload.displayName = updates.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  }
  if (typeof updates.dailyGoalLabel === 'string') {
    payload.dailyGoalLabel = updates.dailyGoalLabel.trim().slice(0, SCHEMA_LIMITS.DAILY_GOAL_MAX);
  }
  if (typeof updates.weeklyTargetDays === 'number') {
    payload.weeklyTargetDays = Math.round(clampNumber(updates.weeklyTargetDays, 1, 7));
  }
  if (typeof updates.vaultLockEnabled === 'boolean') {
    payload.vaultLockEnabled = updates.vaultLockEnabled;
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeJournalEntries(
  uid: string,
  onData: (entries: JournalEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/entries`;
  const q = query(collection(db, 'users', uid, 'entries'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: JournalEntry[] = snapshot.docs.map((d) => ({
        ...(d.data() as Omit<JournalEntry, 'id'>),
        id: d.id,
      }));
      // Sort newest recordedDate first, then createdAt descending
      items.sort((a, b) => {
        if (b.recordedDate !== a.recordedDate) {
          return b.recordedDate.localeCompare(a.recordedDate);
        }
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeJourneyPlaces(
  uid: string,
  onData: (places: JourneyPlace[]) => void
): Unsubscribe {
  const path = `users/${uid}/places`;
  const q = query(collection(db, 'users', uid, 'places'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: JourneyPlace[] = snapshot.docs.map((d) => ({
        ...(d.data() as Omit<JourneyPlace, 'id'>),
        id: d.id,
      }));
      items.sort((a, b) => b.firstVisitedDate.localeCompare(a.firstVisitedDate));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface CreateEntryInput {
  entryId: string;
  title: string;
  reflection: string;
  recordedDate: string;
  placeName: string;
  placeRegion: string;
  latitude?: number;
  longitude?: number;
  consistencyScore: number;
  mood: MoodOption;
  tags: string[];
  durationSec: number;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  thumbnailDataUrl: string;
  editConfig: VideoEditConfig;
  chapters?: VideoChapter[];
}

export async function createJournalEntry(uid: string, input: CreateEntryInput): Promise<void> {
  const entryId = input.entryId;
  if (!SCHEMA_LIMITS.ID_PATTERN.test(entryId)) {
    throw new Error('Invalid entry identifier.');
  }
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);

  const safeDuration = Number(
    clampNumber(input.durationSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC).toFixed(2)
  );
  const allowedMoods: MoodOption[] = [
    'focused',
    'grateful',
    'reflective',
    'challenged',
    'energized',
    'calm',
  ];

  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: (input.title.trim() || 'Untitled reflection').slice(0, SCHEMA_LIMITS.TITLE_MAX),
    reflection: input.reflection.trim().slice(0, SCHEMA_LIMITS.REFLECTION_MAX),
    recordedDate: sanitizeDateString(input.recordedDate),
    placeName: input.placeName.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    placeRegion: input.placeRegion.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    consistencyScore: Math.round(clampNumber(input.consistencyScore, 1, 5)),
    mood: allowedMoods.includes(input.mood) ? input.mood : 'reflective',
    tags: sanitizeTags(input.tags),
    durationSec: safeDuration,
    fileName: input.fileName.trim().slice(0, SCHEMA_LIMITS.FILE_NAME_MAX),
    fileSizeBytes: Math.round(clampNumber(input.fileSizeBytes, 0, SCHEMA_LIMITS.FILE_SIZE_MAX_BYTES)),
    mimeType: (input.mimeType.trim() || 'video/mp4').slice(0, SCHEMA_LIMITS.MIME_TYPE_MAX),
    thumbnailDataUrl: sanitizeThumbnailDataUrl(input.thumbnailDataUrl),
    editConfig: sanitizeEditConfig(input.editConfig, safeDuration > 0 ? safeDuration : undefined),
    chapters: sanitizeChapters(input.chapters || []),
    isArchived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof input.latitude === 'number' &&
    Number.isFinite(input.latitude) &&
    input.latitude >= -90 &&
    input.latitude <= 90 &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.longitude) &&
    input.longitude >= -180 &&
    input.longitude <= 180
  ) {
    payload.latitude = Number(input.latitude.toFixed(5));
    payload.longitude = Number(input.longitude.toFixed(5));
  }

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Action 1 in firestore.rules: editConfig, chapters, thumbnailDataUrl, updatedAt
 */
export async function saveEntryVideoEdits(
  uid: string,
  entryId: string,
  editConfig: VideoEditConfig,
  chapters: VideoChapter[],
  maxDurationSec: number,
  thumbnailDataUrl?: string
): Promise<void> {
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);

  const payload: Record<string, unknown> = {
    editConfig: sanitizeEditConfig(editConfig, maxDurationSec > 0 ? maxDurationSec : undefined),
    chapters: sanitizeChapters(chapters),
    updatedAt: serverTimestamp(),
  };

  if (typeof thumbnailDataUrl === 'string') {
    payload.thumbnailDataUrl = sanitizeThumbnailDataUrl(thumbnailDataUrl);
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Action 2 in firestore.rules: title, reflection, recordedDate, placeName, placeRegion,
 * latitude, longitude, consistencyScore, mood, tags, updatedAt
 */
export async function updateEntryJournalDetails(
  uid: string,
  entryId: string,
  details: {
    title: string;
    reflection: string;
    recordedDate: string;
    placeName: string;
    placeRegion: string;
    latitude?: number | null;
    longitude?: number | null;
    consistencyScore: number;
    mood: MoodOption;
    tags: string[];
  }
): Promise<void> {
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);

  const allowedMoods: MoodOption[] = [
    'focused',
    'grateful',
    'reflective',
    'challenged',
    'energized',
    'calm',
  ];

  const payload: Record<string, unknown> = {
    title: (details.title.trim() || 'Untitled reflection').slice(0, SCHEMA_LIMITS.TITLE_MAX),
    reflection: details.reflection.trim().slice(0, SCHEMA_LIMITS.REFLECTION_MAX),
    recordedDate: sanitizeDateString(details.recordedDate),
    placeName: details.placeName.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    placeRegion: details.placeRegion.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    consistencyScore: Math.round(clampNumber(details.consistencyScore, 1, 5)),
    mood: allowedMoods.includes(details.mood) ? details.mood : 'reflective',
    tags: sanitizeTags(details.tags),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof details.latitude === 'number' &&
    Number.isFinite(details.latitude) &&
    details.latitude >= -90 &&
    details.latitude <= 90 &&
    typeof details.longitude === 'number' &&
    Number.isFinite(details.longitude) &&
    details.longitude >= -180 &&
    details.longitude <= 180
  ) {
    payload.latitude = Number(details.latitude.toFixed(5));
    payload.longitude = Number(details.longitude.toFixed(5));
  } else if (details.latitude === null || details.longitude === null) {
    payload.latitude = deleteField();
    payload.longitude = deleteField();
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Action 3 in firestore.rules: re-link local video file metadata
 */
export async function relinkEntryVideoMetadata(
  uid: string,
  entryId: string,
  meta: {
    fileName: string;
    fileSizeBytes: number;
    mimeType: string;
    durationSec: number;
    thumbnailDataUrl: string;
    editConfig: VideoEditConfig;
  }
): Promise<void> {
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);
  const safeDuration = Number(
    clampNumber(meta.durationSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC).toFixed(2)
  );

  const payload = {
    fileName: meta.fileName.trim().slice(0, SCHEMA_LIMITS.FILE_NAME_MAX),
    fileSizeBytes: Math.round(clampNumber(meta.fileSizeBytes, 0, SCHEMA_LIMITS.FILE_SIZE_MAX_BYTES)),
    mimeType: (meta.mimeType.trim() || 'video/mp4').slice(0, SCHEMA_LIMITS.MIME_TYPE_MAX),
    durationSec: safeDuration,
    thumbnailDataUrl: sanitizeThumbnailDataUrl(meta.thumbnailDataUrl),
    editConfig: sanitizeEditConfig(meta.editConfig, safeDuration > 0 ? safeDuration : undefined),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Action 4 in firestore.rules: archive or restore entry
 */
export async function setEntryArchived(
  uid: string,
  entryId: string,
  isArchived: boolean
): Promise<void> {
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);

  try {
    await updateDoc(ref, {
      isArchived: Boolean(isArchived),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJournalEntry(uid: string, entryId: string): Promise<void> {
  const path = `users/${uid}/entries/${entryId}`;
  const ref = doc(db, 'users', uid, 'entries', entryId);

  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  try {
    await deleteVideoFromVault(uid, entryId);
  } catch {
    // Local cache may not contain a clip for this entry
  }
}

export async function createJourneyPlace(
  uid: string,
  input: {
    name: string;
    region: string;
    notes: string;
    firstVisitedDate: string;
    latitude?: number;
    longitude?: number;
  }
): Promise<string> {
  const placeId = generateSafeDocId('place');
  const path = `users/${uid}/places/${placeId}`;
  const ref = doc(db, 'users', uid, 'places', placeId);

  const payload: Record<string, unknown> = {
    ownerId: uid,
    name: (input.name.trim() || 'Untitled place').slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    region: input.region.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    notes: input.notes.trim().slice(0, SCHEMA_LIMITS.PLACE_NOTES_MAX),
    firstVisitedDate: sanitizeDateString(input.firstVisitedDate),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof input.latitude === 'number' &&
    Number.isFinite(input.latitude) &&
    input.latitude >= -90 &&
    input.latitude <= 90 &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.longitude) &&
    input.longitude >= -180 &&
    input.longitude <= 180
  ) {
    payload.latitude = Number(input.latitude.toFixed(5));
    payload.longitude = Number(input.longitude.toFixed(5));
  }

  try {
    await setDoc(ref, payload);
    return placeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateJourneyPlace(
  uid: string,
  placeId: string,
  input: {
    name: string;
    region: string;
    notes: string;
    firstVisitedDate: string;
    latitude?: number | null;
    longitude?: number | null;
  }
): Promise<void> {
  const path = `users/${uid}/places/${placeId}`;
  const ref = doc(db, 'users', uid, 'places', placeId);

  const payload: Record<string, unknown> = {
    name: (input.name.trim() || 'Untitled place').slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    region: input.region.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    notes: input.notes.trim().slice(0, SCHEMA_LIMITS.PLACE_NOTES_MAX),
    firstVisitedDate: sanitizeDateString(input.firstVisitedDate),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof input.latitude === 'number' &&
    Number.isFinite(input.latitude) &&
    input.latitude >= -90 &&
    input.latitude <= 90 &&
    typeof input.longitude === 'number' &&
    Number.isFinite(input.longitude) &&
    input.longitude >= -180 &&
    input.longitude <= 180
  ) {
    payload.latitude = Number(input.latitude.toFixed(5));
    payload.longitude = Number(input.longitude.toFixed(5));
  } else if (input.latitude === null || input.longitude === null) {
    payload.latitude = deleteField();
    payload.longitude = deleteField();
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJourneyPlace(uid: string, placeId: string): Promise<void> {
  const path = `users/${uid}/places/${placeId}`;
  const ref = doc(db, 'users', uid, 'places', placeId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
