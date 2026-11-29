import type { Timestamp } from 'firebase/firestore';

export type MoodOption =
  | 'focused'
  | 'grateful'
  | 'reflective'
  | 'challenged'
  | 'energized'
  | 'calm';

export type FilterPreset =
  | 'natural'
  | 'warm35mm'
  | 'monochrome'
  | 'golden'
  | 'slate';

export type RotationDegrees = 0 | 90 | 180 | 270;

export interface VideoEditConfig {
  trimStart: number;
  trimEnd: number;
  filterPreset: FilterPreset;
  brightness: number; // 50..150
  contrast: number; // 50..150
  saturation: number; // 0..200
  playbackRate: number; // 0.5..2.0
  volume: number; // 0..1
  muted: boolean;
  rotation: RotationDegrees;
  mirrored: boolean;
  captionText: string;
}

export interface VideoChapter {
  timeSec: number;
  label: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  dailyGoalLabel: string;
  weeklyTargetDays: number;
  vaultLockEnabled: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface JournalEntry {
  id: string;
  ownerId: string;
  title: string;
  reflection: string;
  recordedDate: string; // YYYY-MM-DD
  placeName: string;
  placeRegion: string;
  latitude?: number;
  longitude?: number;
  consistencyScore: number; // 1..5
  mood: MoodOption;
  tags: string[];
  durationSec: number;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  thumbnailDataUrl: string;
  editConfig: VideoEditConfig;
  chapters: VideoChapter[];
  isArchived: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface JourneyPlace {
  id: string;
  ownerId: string;
  name: string;
  region: string;
  notes: string;
  firstVisitedDate: string; // YYYY-MM-DD
  latitude?: number;
  longitude?: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

/**
 * Verbatim schema limits synchronized with firebase-blueprint.json & firestore.rules.
 */
export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]{1,128}$/,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  DISPLAY_NAME_MAX: 100,
  EMAIL_MAX: 254,
  DAILY_GOAL_MAX: 140,
  TITLE_MAX: 160,
  REFLECTION_MAX: 5000,
  PLACE_NAME_MAX: 120,
  PLACE_REGION_MAX: 120,
  PLACE_NOTES_MAX: 1000,
  FILE_NAME_MAX: 200,
  MIME_TYPE_MAX: 80,
  THUMBNAIL_MAX: 160000,
  CAPTION_MAX: 160,
  TAG_MAX_LEN: 40,
  TAGS_MAX_COUNT: 8,
  CHAPTER_LABEL_MAX: 100,
  CHAPTERS_MAX_COUNT: 20,
  DURATION_MAX_SEC: 14400,
  FILE_SIZE_MAX_BYTES: 4294967296,
} as const;

export const MOOD_LABELS: Record<MoodOption, string> = {
  focused: 'Focused',
  grateful: 'Grateful',
  reflective: 'Reflective',
  challenged: 'Challenged',
  energized: 'Energized',
  calm: 'Calm',
};

export const FILTER_PRESET_LABELS: Record<FilterPreset, string> = {
  natural: 'Natural',
  warm35mm: 'Warm 35mm',
  monochrome: 'Monochrome',
  golden: 'Golden Hour',
  slate: 'Cool Slate',
};

export function createDefaultEditConfig(durationSec = 0): VideoEditConfig {
  const safeDuration = clampNumber(durationSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC);
  return {
    trimStart: 0,
    trimEnd: safeDuration,
    filterPreset: 'natural',
    brightness: 100,
    contrast: 100,
    saturation: 100,
    playbackRate: 1,
    volume: 1,
    muted: false,
    rotation: 0,
    mirrored: false,
    captionText: '',
  };
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function getTodayLocalDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function sanitizeDateString(value: string): string {
  const trimmed = value.trim();
  if (SCHEMA_LIMITS.DATE_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return getTodayLocalDateString();
}

export function sanitizeThumbnailDataUrl(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length > 0 &&
    trimmed.length <= SCHEMA_LIMITS.THUMBNAIL_MAX &&
    trimmed.startsWith('data:image/jpeg;base64,')
  ) {
    return trimmed;
  }
  return '';
}

export function sanitizeTags(tags: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of tags) {
    const cleaned = raw.trim().slice(0, SCHEMA_LIMITS.TAG_MAX_LEN);
    if (cleaned.length > 0) {
      unique.add(cleaned);
    }
    if (unique.size >= SCHEMA_LIMITS.TAGS_MAX_COUNT) break;
  }
  return Array.from(unique);
}

export function sanitizeChapters(chapters: VideoChapter[]): VideoChapter[] {
  return chapters
    .map((ch) => ({
      timeSec: Number(clampNumber(ch.timeSec, 0, SCHEMA_LIMITS.DURATION_MAX_SEC).toFixed(2)),
      label: ch.label.trim().slice(0, SCHEMA_LIMITS.CHAPTER_LABEL_MAX),
    }))
    .filter((ch) => ch.label.length > 0)
    .sort((a, b) => a.timeSec - b.timeSec)
    .slice(0, SCHEMA_LIMITS.CHAPTERS_MAX_COUNT);
}

export function sanitizeEditConfig(cfg: VideoEditConfig, maxDuration?: number): VideoEditConfig {
  const allowedPresets: FilterPreset[] = ['natural', 'warm35mm', 'monochrome', 'golden', 'slate'];
  const allowedRotations: RotationDegrees[] = [0, 90, 180, 270];
  const upperBound =
    typeof maxDuration === 'number' && maxDuration > 0
      ? Math.min(maxDuration, SCHEMA_LIMITS.DURATION_MAX_SEC)
      : SCHEMA_LIMITS.DURATION_MAX_SEC;

  const trimStart = Number(clampNumber(cfg.trimStart, 0, upperBound).toFixed(2));
  const trimEnd = Number(clampNumber(cfg.trimEnd, trimStart, upperBound).toFixed(2));
  const rotation = allowedRotations.includes(cfg.rotation) ? cfg.rotation : 0;
  const filterPreset = allowedPresets.includes(cfg.filterPreset) ? cfg.filterPreset : 'natural';

  return {
    trimStart,
    trimEnd,
    filterPreset,
    brightness: Math.round(clampNumber(cfg.brightness, 50, 150)),
    contrast: Math.round(clampNumber(cfg.contrast, 50, 150)),
    saturation: Math.round(clampNumber(cfg.saturation, 0, 200)),
    playbackRate: Number(clampNumber(cfg.playbackRate, 0.5, 2.0).toFixed(2)),
    volume: Number(clampNumber(cfg.volume, 0, 1).toFixed(2)),
    muted: Boolean(cfg.muted),
    rotation,
    mirrored: Boolean(cfg.mirrored),
    captionText: cfg.captionText.trim().slice(0, SCHEMA_LIMITS.CAPTION_MAX),
  };
}

export function computeCssFilter(cfg: VideoEditConfig): string {
  const parts: string[] = [];
  if (cfg.filterPreset === 'warm35mm') {
    parts.push('sepia(0.24)', 'contrast(1.06)', 'saturate(1.08)');
  } else if (cfg.filterPreset === 'monochrome') {
    parts.push('grayscale(1)', 'contrast(1.14)');
  } else if (cfg.filterPreset === 'golden') {
    parts.push('sepia(0.32)', 'saturate(1.22)', 'brightness(1.04)');
  } else if (cfg.filterPreset === 'slate') {
    parts.push('hue-rotate(12deg)', 'saturate(0.84)', 'contrast(1.08)');
  }
  parts.push(`brightness(${cfg.brightness}%)`);
  parts.push(`contrast(${cfg.contrast}%)`);
  parts.push(`saturate(${cfg.saturation}%)`);
  return parts.join(' ');
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatEditorialDate(dateStr: string): string {
  if (!SCHEMA_LIMITS.DATE_PATTERN.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
