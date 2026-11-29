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
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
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

function generateSafeDocId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${random}`.slice(0, 64);
}

const VALID_MOODS: MoodOption[] = [
  'focused',
  'grateful',
  'reflective',
  'challenged',
  'energized',
  'calm',
];

function sanitizeMood(value: MoodOption): MoodOption {
  return VALID_MOODS.includes(value) ? value : 'reflective';
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const payload = {
      uid: user.uid,
      displayName: (user.displayName || 'Journal Owner').trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
      email: (user.email || '').trim().slice(0, SCHEMA_LIMITS.EMAIL_MAX),
      dailyGoalLabel: 'Speak honestly for 2 minutes and note one lesson from today.',
      weeklyTargetDays: 5,
      vaultLockEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return {
      uid: payload.uid,
      displayName: payload.displayName,
      email: payload.email,
      dailyGoalLabel: payload.dailyGoalLabel,
      weeklyTargetDays: payload.weeklyTargetDays,
      vaultLockEnabled: payload.vaultLockEnabled,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileSettings(
  userId: string,
  updates: {
    displayName: string;
    dailyGoalLabel: string;
    weeklyTargetDays: number;
    vaultLockEnabled: boolean;
  }
): Promise<void> {
  const path = `users/${userId}`;
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, {
      displayName: updates.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
      dailyGoalLabel: updates.dailyGoalLabel.trim().slice(0, SCHEMA_LIMITS.DAILY_GOAL_MAX),
      weeklyTargetDays: Math.round(clampNumber(updates.weeklyTargetDays, 1, 7)),
      vaultLockEnabled: Boolean(updates.vaultLockEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToEntries(
  userId: string,
  onData: (entries: JournalEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/entries`;
  const q = query(collection(db, 'users', userId, 'entries'), where('ownerId', '==', userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: JournalEntry[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<JournalEntry, 'id'>),
      }));
      // Sort client-side by recordedDate desc, then createdAt desc (avoids composite index errors)
      list.sort((a, b) => {
        if (b.recordedDate !== a.recordedDate) {
          return b.recordedDate.localeCompare(a.recordedDate);
        }
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export function subscribeToPlaces(
  userId: string,
  onData: (places: JourneyPlace[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/places`;
  const q = query(collection(db, 'users', userId, 'places'), where('ownerId', '==', userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: JourneyPlace[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<JourneyPlace, 'id'>),
      }));
      list.sort((a, b) => b.firstVisitedDate.localeCompare(a.firstVisitedDate));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export interface CreateEntryInput {
  entryId?: string;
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
  chapters: VideoChapter[];
}

export async function createJournalEntry(
  userId: string,
  input: CreateEntryInput
): Promise<string> {
  const entryId =
    input.entryId && SCHEMA_LIMITS.ID_PATTERN.test(input.entryId)
      ? input.entryId
      : generateSafeDocId('entry');
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);

  const safeTitle = input.title.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Reflection';
  const safeDuration = Number(clampNumber(input.durationSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC).toFixed(2));
  const payload: Record<string, unknown> = {
    ownerId: userId,
    title: safeTitle,
    reflection: input.reflection.trim().slice(0, SCHEMA_LIMITS.REFLECTION_MAX),
    recordedDate: sanitizeDateString(input.recordedDate),
    placeName: input.placeName.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    placeRegion: input.placeRegion.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    consistencyScore: Math.round(clampNumber(input.consistencyScore, 1, 5)),
    mood: sanitizeMood(input.mood),
    tags: sanitizeTags(input.tags),
    durationSec: safeDuration,
    fileName: input.fileName.trim().slice(0, SCHEMA_LIMITS.FILE_NAME_MAX),
    fileSizeBytes: Math.round(clampNumber(input.fileSizeBytes, 0, SCHEMA_LIMITS.FILE_SIZE_MAX_BYTES)),
    mimeType: (input.mimeType || 'video/mp4').trim().slice(0, SCHEMA_LIMITS.MIME_TYPE_MAX),
    thumbnailDataUrl: sanitizeThumbnailDataUrl(input.thumbnailDataUrl),
    editConfig: sanitizeEditConfig(input.editConfig, safeDuration > 0 ? safeDuration : undefined),
    chapters: sanitizeChapters(input.chapters),
    isArchived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.latitude === 'number' && Number.isFinite(input.latitude)) {
    payload.latitude = clampNumber(input.latitude, -90, 90);
  }
  if (typeof input.longitude === 'number' && Number.isFinite(input.longitude)) {
    payload.longitude = clampNumber(input.longitude, -180, 180);
  }

  try {
    await setDoc(ref, payload);
    return entryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/** Action 1: Save non-destructive video edits, chapters, and optional cover frame */
export async function saveEntryVideoEdits(
  userId: string,
  entryId: string,
  editConfig: VideoEditConfig,
  chapters: VideoChapter[],
  thumbnailDataUrl: string,
  durationSec?: number
): Promise<void> {
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);
  try {
    await updateDoc(ref, {
      editConfig: sanitizeEditConfig(editConfig, durationSec && durationSec > 0 ? durationSec : undefined),
      chapters: sanitizeChapters(chapters),
      thumbnailDataUrl: sanitizeThumbnailDataUrl(thumbnailDataUrl),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Action 2: Edit reflection notes, place, date, consistency score, mood, or tags */
export async function updateEntryJournalDetails(
  userId: string,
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
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);

  const safeTitle = details.title.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX) || 'Untitled Reflection';
  const payload: Record<string, unknown> = {
    title: safeTitle,
    reflection: details.reflection.trim().slice(0, SCHEMA_LIMITS.REFLECTION_MAX),
    recordedDate: sanitizeDateString(details.recordedDate),
    placeName: details.placeName.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX),
    placeRegion: details.placeRegion.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    consistencyScore: Math.round(clampNumber(details.consistencyScore, 1, 5)),
    mood: sanitizeMood(details.mood),
    tags: sanitizeTags(details.tags),
    updatedAt: serverTimestamp(),
  };

  if (typeof details.latitude === 'number' && Number.isFinite(details.latitude)) {
    payload.latitude = clampNumber(details.latitude, -90, 90);
  } else if (details.latitude === null) {
    payload.latitude = deleteField();
  }

  if (typeof details.longitude === 'number' && Number.isFinite(details.longitude)) {
    payload.longitude = clampNumber(details.longitude, -180, 180);
  } else if (details.longitude === null) {
    payload.longitude = deleteField();
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Action 3: Re-link a local video file on another device */
export async function relinkEntryVideoMetadata(
  userId: string,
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
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);
  const safeDuration = Number(clampNumber(meta.durationSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC).toFixed(2));
  try {
    await updateDoc(ref, {
      fileName: meta.fileName.trim().slice(0, SCHEMA_LIMITS.FILE_NAME_MAX),
      fileSizeBytes: Math.round(clampNumber(meta.fileSizeBytes, 0, SCHEMA_LIMITS.FILE_SIZE_MAX_BYTES)),
      mimeType: (meta.mimeType || 'video/mp4').trim().slice(0, SCHEMA_LIMITS.MIME_TYPE_MAX),
      durationSec: safeDuration,
      thumbnailDataUrl: sanitizeThumbnailDataUrl(meta.thumbnailDataUrl),
      editConfig: sanitizeEditConfig(meta.editConfig, safeDuration > 0 ? safeDuration : undefined),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Action 4: Archive or restore entry */
export async function setEntryArchived(
  userId: string,
  entryId: string,
  isArchived: boolean
): Promise<void> {
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);
  try {
    await updateDoc(ref, {
      isArchived: Boolean(isArchived),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJournalEntry(userId: string, entryId: string): Promise<void> {
  const path = `users/${userId}/entries/${entryId}`;
  const ref = doc(db, 'users', userId, 'entries', entryId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createJourneyPlace(
  userId: string,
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
  const path = `users/${userId}/places/${placeId}`;
  const ref = doc(db, 'users', userId, 'places', placeId);

  const payload: Record<string, unknown> = {
    ownerId: userId,
    name: input.name.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX) || 'Unnamed Place',
    region: input.region.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    notes: input.notes.trim().slice(0, SCHEMA_LIMITS.PLACE_NOTES_MAX),
    firstVisitedDate: sanitizeDateString(input.firstVisitedDate),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.latitude === 'number' && Number.isFinite(input.latitude)) {
    payload.latitude = clampNumber(input.latitude, -90, 90);
  }
  if (typeof input.longitude === 'number' && Number.isFinite(input.longitude)) {
    payload.longitude = clampNumber(input.longitude, -180, 180);
  }

  try {
    await setDoc(ref, payload);
    return placeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateJourneyPlace(
  userId: string,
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
  const path = `users/${userId}/places/${placeId}`;
  const ref = doc(db, 'users', userId, 'places', placeId);

  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, SCHEMA_LIMITS.PLACE_NAME_MAX) || 'Unnamed Place',
    region: input.region.trim().slice(0, SCHEMA_LIMITS.PLACE_REGION_MAX),
    notes: input.notes.trim().slice(0, SCHEMA_LIMITS.PLACE_NOTES_MAX),
    firstVisitedDate: sanitizeDateString(input.firstVisitedDate),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.latitude === 'number' && Number.isFinite(input.latitude)) {
    payload.latitude = clampNumber(input.latitude, -90, 90);
  } else if (input.latitude === null) {
    payload.latitude = deleteField();
  }

  if (typeof input.longitude === 'number' && Number.isFinite(input.longitude)) {
    payload.longitude = clampNumber(input.longitude, -180, 180);
  } else if (input.longitude === null) {
    payload.longitude = deleteField();
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJourneyPlace(userId: string, placeId: string): Promise<void> {
  const path = `users/${userId}/places/${placeId}`;
  const ref = doc(db, 'users', userId, 'places', placeId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
