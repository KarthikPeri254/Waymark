import { SCHEMA_LIMITS } from '../types/journal';

const DB_NAME = 'waymark_private_video_vault';
const DB_VERSION = 1;
const STORE_NAME = 'videos';

interface StoredVideoRecord {
  key: string; // `${ownerId}:${entryId}`
  ownerId: string;
  entryId: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  savedAt: number;
}

const ALLOWED_VIDEO_MIME_PREFIXES = ['video/'];

function makeVaultKey(ownerId: string, entryId: string): string {
  return `${ownerId}:${entryId}`;
}

function openVaultDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('ownerId', 'ownerId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open private video vault'));
  });
}

export function validateVideoFile(file: File | Blob, fileName = 'recording.webm'): {
  valid: boolean;
  reason?: string;
} {
  if (file.size <= 0) {
    return { valid: false, reason: 'The selected video file is empty.' };
  }
  if (file.size > SCHEMA_LIMITS.FILE_SIZE_MAX_BYTES) {
    return { valid: false, reason: 'Video file exceeds the 4 GB browser storage limit.' };
  }
  const mime = (file.type || '').toLowerCase();
  const hasVideoMime = ALLOWED_VIDEO_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));
  const hasVideoExt = /\.(mp4|mov|webm|m4v|mkv|ogv|3gp)$/i.test(fileName);
  if (!hasVideoMime && !hasVideoExt) {
    return { valid: false, reason: 'Please choose a valid video file (MP4, MOV, WebM, or M4V).' };
  }
  return { valid: true };
}

export async function saveVideoToVault(
  ownerId: string,
  entryId: string,
  blob: Blob,
  fileName: string
): Promise<void> {
  const db = await openVaultDB();
  const record: StoredVideoRecord = {
    key: makeVaultKey(ownerId, entryId),
    ownerId,
    entryId,
    blob,
    fileName: fileName.slice(0, SCHEMA_LIMITS.FILE_NAME_MAX),
    mimeType: (blob.type || 'video/mp4').slice(0, SCHEMA_LIMITS.MIME_TYPE_MAX),
    sizeBytes: blob.size,
    savedAt: Date.now(),
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to store video in private local vault'));
    };
  });
}

export async function loadVideoFromVault(
  ownerId: string,
  entryId: string
): Promise<Blob | null> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(makeVaultKey(ownerId, entryId));
    req.onsuccess = () => {
      const record = req.result as StoredVideoRecord | undefined;
      db.close();
      if (record && record.ownerId === ownerId) {
        resolve(record.blob);
      } else {
        resolve(null);
      }
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to read video from private local vault'));
    };
  });
}

export async function deleteVideoFromVault(ownerId: string, entryId: string): Promise<void> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(makeVaultKey(ownerId, entryId));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to remove video from private local vault'));
    };
  });
}

export async function getVaultStatsForOwner(ownerId: string): Promise<{
  clipCount: number;
  totalBytes: number;
  entryIds: Set<string>;
}> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('ownerId');
    const req = index.getAll(ownerId);
    req.onsuccess = () => {
      const records = (req.result as StoredVideoRecord[]) || [];
      let totalBytes = 0;
      const entryIds = new Set<string>();
      for (const r of records) {
        totalBytes += r.sizeBytes || r.blob?.size || 0;
        entryIds.add(r.entryId);
      }
      db.close();
      resolve({ clipCount: records.length, totalBytes, entryIds });
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to inspect local video vault'));
    };
  });
}

export async function purgeOwnerVault(ownerId: string): Promise<number> {
  const db = await openVaultDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('ownerId');
    const req = index.getAllKeys(ownerId);
    let removed = 0;
    req.onsuccess = () => {
      const keys = req.result || [];
      removed = keys.length;
      for (const k of keys) {
        store.delete(k);
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve(removed);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to purge private local video vault'));
    };
  });
}

/**
 * Extracts real duration and generates a lightweight compressed JPEG poster frame (< 120KB)
 * strictly starting with `data:image/jpeg;base64,` for Firestore schema compliance.
 */
export async function extractVideoMetadataAndPoster(
  blob: Blob,
  seekTimeSec?: number
): Promise<{ durationSec: number; thumbnailDataUrl: string }> {
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video metadata timed out')), 12000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Could not decode video metadata'));
      };
    });

    const rawDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const durationSec = Math.min(rawDuration, SCHEMA_LIMITS.DURATION_MAX_SEC);

    const targetSeek =
      typeof seekTimeSec === 'number'
        ? Math.max(0, Math.min(seekTimeSec, Math.max(0, durationSec - 0.1)))
        : Math.min(1.0, durationSec * 0.2);

    await new Promise<void>((resolve) => {
      const fallbackTimer = window.setTimeout(resolve, 2500);
      video.onseeked = () => {
        window.clearTimeout(fallbackTimer);
        resolve();
      };
      try {
        video.currentTime = targetSeek;
      } catch {
        window.clearTimeout(fallbackTimer);
        resolve();
      }
    });

    const thumbnailDataUrl = captureVideoFrameAsJpeg(video);
    return { durationSec: Number(durationSec.toFixed(2)), thumbnailDataUrl };
  } catch {
    return { durationSec: 0, thumbnailDataUrl: '' };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrameAsJpeg(
  video: HTMLVideoElement,
  filterCss?: string,
  rotation: 0 | 90 | 180 | 270 = 0,
  mirrored = false
): string {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const rotated90 = rotation === 90 || rotation === 270;
  const srcW = rotated90 ? vh : vw;
  const srcH = rotated90 ? vw : vh;

  const maxWidth = 480;
  const scale = Math.min(1, maxWidth / srcW);
  const canvasW = Math.max(120, Math.round(srcW * scale));
  const canvasH = Math.max(90, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#0B0B0C';
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.save();
  if (filterCss) {
    ctx.filter = filterCss;
  }
  ctx.translate(canvasW / 2, canvasH / 2);
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }
  if (mirrored) {
    ctx.scale(-1, 1);
  }
  const drawW = rotated90 ? canvasH : canvasW;
  const drawH = rotated90 ? canvasW : canvasH;
  ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  let quality = 0.72;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > 145000 && quality > 0.35) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > SCHEMA_LIMITS.THUMBNAIL_MAX || !dataUrl.startsWith('data:image/jpeg;base64,')) {
    return '';
  }
  return dataUrl;
}
