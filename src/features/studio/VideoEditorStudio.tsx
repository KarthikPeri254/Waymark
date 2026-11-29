import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bookmark,
  Camera,
  Check,
  Download,
  FlipHorizontal2,
  Pause,
  Play,
  Plus,
  RotateCw,
  Save,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  computeCssFilter,
  createDefaultEditConfig,
  FILTER_PRESET_LABELS,
  formatBytes,
  formatEditorialDate,
  formatTimecode,
  MOOD_LABELS,
  SCHEMA_LIMITS,
  type FilterPreset,
  type JournalEntry,
  type MoodOption,
  type RotationDegrees,
  type VideoChapter,
  type VideoEditConfig,
} from '../../types/journal';
import {
  captureVideoFrameAsJpeg,
  extractVideoMetadataAndPoster,
  loadVideoFromVault,
  saveVideoToVault,
  validateVideoFile,
} from '../../services/videoVault';
import { exportEditedVideo } from '../../utils/videoExport';
import {
  deleteJournalEntry,
  relinkEntryVideoMetadata,
  saveEntryVideoEdits,
  setEntryArchived,
  updateEntryJournalDetails,
} from '../../services/journalService';

interface VideoEditorStudioProps {
  uid: string;
  entry: JournalEntry;
  existingPlaces: string[];
  onClose: () => void;
  onDeleted: () => void;
  onVaultChanged: () => void;
}

type InspectorTab = 'trim' | 'look' | 'chapters' | 'notes';

const PRESETS: FilterPreset[] = ['natural', 'warm35mm', 'monochrome', 'golden', 'slate'];
const SPEEDS = [0.75, 1, 1.25, 1.5];
const MOODS: MoodOption[] = [
  'focused',
  'grateful',
  'reflective',
  'challenged',
  'energized',
  'calm',
];

export function VideoEditorStudio({
  uid,
  entry,
  existingPlaces,
  onClose,
  onDeleted,
  onVaultChanged,
}: VideoEditorStudioProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('trim');

  // Local video blob loading
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loadingBlob, setLoadingBlob] = useState(true);
  const [relinking, setRelinking] = useState(false);

  // Playback state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(entry.editConfig.trimStart || 0);
  const [mediaDuration, setMediaDuration] = useState(entry.durationSec || 0);

  // Non-destructive edit state (Action 1)
  const [editConfig, setEditConfig] = useState<VideoEditConfig>({ ...entry.editConfig });
  const [chapters, setChapters] = useState<VideoChapter[]>([...entry.chapters]);
  const [pendingThumbnail, setPendingThumbnail] = useState<string | undefined>(undefined);
  const [newChapterLabel, setNewChapterLabel] = useState('');
  const [savingEdits, setSavingEdits] = useState(false);
  const [editsSavedBanner, setEditsSavedBanner] = useState<string | null>(null);

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  // Reflection / notes state (Action 2)
  const [title, setTitle] = useState(entry.title);
  const [recordedDate, setRecordedDate] = useState(entry.recordedDate);
  const [placeName, setPlaceName] = useState(entry.placeName);
  const [placeRegion, setPlaceRegion] = useState(entry.placeRegion);
  const [consistencyScore, setConsistencyScore] = useState(entry.consistencyScore);
  const [mood, setMood] = useState<MoodOption>(entry.mood);
  const [tagsInput, setTagsInput] = useState(entry.tags.join(', '));
  const [reflection, setReflection] = useState(entry.reflection);
  const [savingNotes, setSavingNotes] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Escape key closes editor when not exporting
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exporting, onClose]);

  // Load local video blob from IndexedDB
  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setLoadingBlob(true);

    loadVideoFromVault(uid, entry.id)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          createdUrl = URL.createObjectURL(blob);
          setVideoBlob(blob);
          setVideoUrl(createdUrl);
        } else {
          setVideoBlob(null);
          setVideoUrl(null);
        }
      })
      .catch(() => {
        if (!active) return;
        setVideoBlob(null);
        setVideoUrl(null);
      })
      .finally(() => {
        if (active) setLoadingBlob(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [uid, entry.id]);

  // Keep video playback properties synced with editConfig
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = editConfig.playbackRate;
    el.muted = editConfig.muted;
    el.volume = editConfig.muted ? 0 : editConfig.volume;
  }, [editConfig.playbackRate, editConfig.muted, editConfig.volume, videoUrl]);

  const effectiveDuration = Math.max(mediaDuration, entry.durationSec, editConfig.trimEnd, 0.1);
  const safeTrimEnd =
    editConfig.trimEnd > editConfig.trimStart ? editConfig.trimEnd : effectiveDuration;
  const trimmedLength = Math.max(0, safeTrimEnd - editConfig.trimStart);

  const filterCss = useMemo(() => computeCssFilter(editConfig), [editConfig]);

  const placeDateStamp = useMemo(() => {
    const parts = [entry.placeName, formatEditorialDate(entry.recordedDate)].filter(Boolean);
    return parts.join(' · ');
  }, [entry.placeName, entry.recordedDate]);

  const handleVideoLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setMediaDuration(el.duration);
      if (editConfig.trimEnd <= 0 || editConfig.trimEnd > el.duration) {
        setEditConfig((prev) => ({
          ...prev,
          trimEnd: Number(el.duration.toFixed(2)),
        }));
      }
    }
    el.currentTime = editConfig.trimStart || 0;
    setCurrentTime(editConfig.trimStart || 0);
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    const t = el.currentTime;
    setCurrentTime(t);
    if (isPlaying && safeTrimEnd > editConfig.trimStart + 0.1 && t >= safeTrimEnd) {
      el.currentTime = editConfig.trimStart;
      setCurrentTime(editConfig.trimStart);
    }
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.currentTime < editConfig.trimStart || el.currentTime >= safeTrimEnd - 0.05) {
        el.currentTime = editConfig.trimStart;
      }
      void el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(sec, effectiveDuration));
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    setCurrentTime(clamped);
  };

  const handleRotate = () => {
    const order: RotationDegrees[] = [0, 90, 180, 270];
    const next = order[(order.indexOf(editConfig.rotation) + 1) % order.length];
    setEditConfig((prev) => ({ ...prev, rotation: next }));
  };

  const handleCaptureCoverFrame = () => {
    const el = videoRef.current;
    if (!el) return;
    const dataUrl = captureVideoFrameAsJpeg(el, filterCss, editConfig.rotation, editConfig.mirrored);
    if (dataUrl) {
      setPendingThumbnail(dataUrl);
      setEditsSavedBanner('Cover frame captured — click Save Edits to keep it.');
    }
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newChapterLabel.trim().slice(0, SCHEMA_LIMITS.CHAPTER_LABEL_MAX);
    if (!label) return;
    if (chapters.length >= SCHEMA_LIMITS.CHAPTERS_MAX_COUNT) {
      setStatusError(`Maximum of ${SCHEMA_LIMITS.CHAPTERS_MAX_COUNT} chapters per entry.`);
      return;
    }
    const next = [...chapters, { timeSec: Number(currentTime.toFixed(2)), label }].sort(
      (a, b) => a.timeSec - b.timeSec
    );
    setChapters(next);
    setNewChapterLabel('');
    setStatusError(null);
  };

  const handleRemoveChapter = (idx: number) => {
    setChapters((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveVideoEdits = async () => {
    setSavingEdits(true);
    setStatusError(null);
    setEditsSavedBanner(null);
    try {
      await saveEntryVideoEdits(
        uid,
        entry.id,
        editConfig,
        chapters,
        effectiveDuration,
        pendingThumbnail
      );
      setPendingThumbnail(undefined);
      setEditsSavedBanner('Video edits & chapters saved to your private archive.');
      window.setTimeout(() => setEditsSavedBanner(null), 3500);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to save video edits.');
    } finally {
      setSavingEdits(false);
    }
  };

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNotes(true);
    setStatusError(null);
    setEditsSavedBanner(null);
    try {
      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await updateEntryJournalDetails(uid, entry.id, {
        title,
        reflection,
        recordedDate,
        placeName,
        placeRegion,
        latitude: entry.latitude,
        longitude: entry.longitude,
        consistencyScore,
        mood,
        tags: parsedTags,
      });
      setEditsSavedBanner('Journal notes & place details saved.');
      window.setTimeout(() => setEditsSavedBanner(null), 3500);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to save notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleRelinkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateVideoFile(file, file.name);
    if (!check.valid) {
      setStatusError(check.reason || 'Invalid video file.');
      return;
    }

    setRelinking(true);
    setStatusError(null);
    try {
      await saveVideoToVault(uid, entry.id, file, file.name);
      const meta = await extractVideoMetadataAndPoster(file);
      const nextCfg = createDefaultEditConfig(meta.durationSec);
      await relinkEntryVideoMetadata(uid, entry.id, {
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type || 'video/mp4',
        durationSec: meta.durationSec,
        thumbnailDataUrl: meta.thumbnailDataUrl || entry.thumbnailDataUrl,
        editConfig: nextCfg,
      });

      if (videoUrl) URL.revokeObjectURL(videoUrl);
      const nextUrl = URL.createObjectURL(file);
      setVideoBlob(file);
      setVideoUrl(nextUrl);
      setMediaDuration(meta.durationSec);
      setEditConfig(nextCfg);
      onVaultChanged();
      setEditsSavedBanner('Video file linked to this device.');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not link video file.');
    } finally {
      setRelinking(false);
    }
  };

  const handleExport = async () => {
    if (!videoBlob) return;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    setExporting(true);
    setExportProgress(0);
    setStatusError(null);

    try {
      const exportedBlob = await exportEditedVideo(
        videoBlob,
        editConfig,
        placeDateStamp,
        (pct) => setExportProgress(pct)
      );
      const dlUrl = URL.createObjectURL(exportedBlob);
      const a = document.createElement('a');
      const safeName = (title || 'waymark_journal')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 48);
      a.href = dlUrl;
      a.download = `${safeName}_${recordedDate}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
      setEditsSavedBanner('Edited video downloaded privately to your device.');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleToggleArchive = async () => {
    try {
      await setEntryArchived(uid, entry.id, !entry.isArchived);
      onClose();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to update archive status.');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteJournalEntry(uid, entry.id);
      onVaultChanged();
      onDeleted();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to delete entry.');
      setDeleting(false);
    }
  };

  const trimStartPct = (editConfig.trimStart / effectiveDuration) * 100;
  const trimEndPct = (safeTrimEnd / effectiveDuration) * 100;
  const playheadPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));

  const rotatedSideways = editConfig.rotation === 90 || editConfig.rotation === 270;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0B0C] text-[#F4F4F2] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`Editing ${entry.title}`}
    >
      {/* Top Studio Bar */}
      <header className="h-16 px-4 sm:px-6 border-b border-white/10 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            aria-label="Close video studio"
            className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-editorial text-base sm:text-lg font-medium text-white truncate">
              {title || entry.title}
            </h2>
            <p className="text-xs text-white/55 truncate">
              {formatEditorialDate(recordedDate)}
              {placeName ? ` · ${placeName}` : ''}
              {` · Consistency ${consistencyScore}/5`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {videoBlob && (
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/20 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {exporting ? `Exporting ${exportProgress}%` : 'Export Clip'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveVideoEdits()}
            disabled={savingEdits || exporting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D9381E] text-white text-xs font-semibold hover:bg-[#BF2F18] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
          >
            <Save className="w-3.5 h-3.5" />
            {savingEdits ? 'Saving...' : 'Save Edits'}
          </button>
        </div>
      </header>

      {/* Main Split Studio */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Cinema Theater Viewport & Trim Scrubber */}
        <div className="flex-1 min-h-0 flex flex-col bg-[#070708] p-4 sm:p-6 overflow-y-auto">
          <div className="flex-1 min-h-[240px] flex items-center justify-center relative rounded-2xl overflow-hidden bg-black border border-white/10">
            {loadingBlob ? (
              <p className="text-sm text-white/60">Opening local video clip...</p>
            ) : videoUrl ? (
              <>
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  onLoadedMetadata={handleVideoLoadedMetadata}
                  onTimeUpdate={handleTimeUpdate}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onClick={togglePlay}
                  style={{
                    filter: filterCss,
                    transform: `rotate(${editConfig.rotation}deg) scaleX(${editConfig.mirrored ? -1 : 1}) ${
                      rotatedSideways ? 'scale(0.66)' : ''
                    }`,
                  }}
                  className="max-h-[58vh] w-full h-full object-contain transition-transform duration-150 cursor-pointer"
                />

                {/* Live Caption Overlay Preview */}
                {editConfig.captionText.trim().length > 0 && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-6 pt-10 pb-5">
                    <p className="text-base sm:text-lg font-medium text-white leading-snug">
                      {editConfig.captionText}
                    </p>
                    {placeDateStamp && (
                      <p className="text-xs font-mono text-white/75 mt-1">{placeDateStamp}</p>
                    )}
                  </div>
                )}

                {exporting && (
                  <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <p className="font-editorial text-xl text-white">
                      Rendering your edited video locally
                    </p>
                    <p className="font-mono text-sm text-white/75 tabular-nums">
                      {exportProgress}% complete
                    </p>
                    <div className="w-64 h-1.5 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full bg-[#D9381E] transition-all duration-150"
                        style={{ width: `${exportProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
                {entry.thumbnailDataUrl && (
                  <img
                    src={entry.thumbnailDataUrl}
                    alt={entry.title}
                    referrerPolicy="no-referrer"
                    className="w-56 aspect-video object-cover rounded-xl border border-white/15 opacity-75"
                  />
                )}
                <div className="max-w-md space-y-1.5">
                  <p className="font-editorial text-lg text-white">
                    Raw video is stored privately on the original device
                  </p>
                  <p className="text-xs text-white/60 leading-relaxed">
                    Your notes, chapters, and edit settings are synced here. Attach the video file
                    ({entry.fileName || 'video'}) on this device to play, trim, or export it.
                  </p>
                </div>
                <input
                  ref={relinkInputRef}
                  type="file"
                  accept="video/*,.mp4,.mov,.webm,.m4v"
                  onChange={(e) => void handleRelinkFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={relinking}
                  onClick={() => relinkInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#141413] text-xs font-semibold hover:bg-white/90 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {relinking ? 'Linking video...' : 'Attach Video File From This Device'}
                </button>
              </div>
            )}
          </div>

          {/* Transport & Visual Trim Timeline */}
          {videoUrl && (
            <div className="mt-4 space-y-3 shrink-0">
              {/* Visual Trim Track */}
              <div className="space-y-2">
                <div
                  className="relative h-10 rounded-xl bg-white/8 border border-white/10 overflow-hidden cursor-pointer select-none"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seekTo(ratio * effectiveDuration);
                  }}
                >
                  {/* Active trimmed window */}
                  <div
                    className="absolute top-0 bottom-0 bg-[#D9381E]/25 border-x-2 border-[#D9381E]"
                    style={{
                      left: `${trimStartPct}%`,
                      width: `${Math.max(0.5, trimEndPct - trimStartPct)}%`,
                    }}
                  />

                  {/* Chapter ticks */}
                  {chapters.map((ch, idx) => {
                    const leftPct = Math.min(100, (ch.timeSec / effectiveDuration) * 100);
                    return (
                      <button
                        key={`${ch.timeSec}-${idx}`}
                        type="button"
                        title={`${formatTimecode(ch.timeSec)} — ${ch.label}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          seekTo(ch.timeSec);
                        }}
                        style={{ left: `${leftPct}%` }}
                        className="absolute top-1.5 w-2 h-2 -ml-1 rounded-full bg-amber-300 hover:scale-125 transition-transform cursor-pointer"
                      />
                    );
                  })}

                  {/* Playhead */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none"
                    style={{ left: `${playheadPct}%` }}
                  />
                </div>

                {/* Playback Transport Row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="w-10 h-10 rounded-xl bg-white text-[#141413] flex items-center justify-center hover:bg-white/90 transition-colors cursor-pointer"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      )}
                    </button>

                    <div className="font-mono text-xs tabular-nums text-white/85">
                      <span>{formatTimecode(currentTime)}</span>
                      <span className="text-white/40 mx-1.5">/</span>
                      <span className="text-white/60">{formatTimecode(effectiveDuration)}</span>
                    </div>

                    <span className="text-xs text-white/50 hidden sm:inline font-mono tabular-nums">
                      Selected cut: {formatTimecode(trimmedLength)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({
                          ...prev,
                          trimStart: Number(Math.min(currentTime, safeTrimEnd - 0.2).toFixed(2)),
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Set In ({formatTimecode(currentTime)})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({
                          ...prev,
                          trimEnd: Number(Math.max(currentTime, prev.trimStart + 0.2).toFixed(2)),
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Set Out ({formatTimecode(currentTime)})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Status banners */}
          {editsSavedBanner && (
            <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{editsSavedBanner}</span>
            </div>
          )}
          {statusError && (
            <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#D9381E]/20 border border-[#D9381E]/40 text-xs text-red-200">
              {statusError}
            </div>
          )}
        </div>

        {/* Right: Editing Inspector Rail */}
        <aside className="w-full lg:w-[400px] border-t lg:border-t-0 lg:border-l border-white/10 bg-[#121214] flex flex-col shrink-0 max-h-[45vh] lg:max-h-none">
          {/* Inspector Segmented Tabs */}
          <div className="p-3 border-b border-white/10 grid grid-cols-4 gap-1 shrink-0">
            {(
              [
                { id: 'trim', label: 'Trim', icon: Scissors },
                { id: 'look', label: 'Look', icon: SlidersHorizontal },
                { id: 'chapters', label: 'Chapters', icon: Bookmark },
                { id: 'notes', label: 'Notes', icon: Archive },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === id
                    ? 'bg-white text-[#141413]'
                    : 'text-white/65 hover:text-white hover:bg-white/8'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {activeTab === 'trim' && (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-white">Trim Bounds</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({
                          ...prev,
                          trimStart: 0,
                          trimEnd: Number(effectiveDuration.toFixed(2)),
                        }))
                      }
                      className="text-xs text-white/55 hover:text-white cursor-pointer"
                    >
                      Reset cut
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-white/70 font-mono tabular-nums">
                      <span>In Point</span>
                      <span>{formatTimecode(editConfig.trimStart)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, safeTrimEnd - 0.1)}
                      step={0.1}
                      value={editConfig.trimStart}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEditConfig((prev) => ({ ...prev, trimStart: val }));
                        seekTo(val);
                      }}
                      className="w-full waymark-range"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-white/70 font-mono tabular-nums">
                      <span>Out Point</span>
                      <span>{formatTimecode(safeTrimEnd)}</span>
                    </div>
                    <input
                      type="range"
                      min={Math.min(effectiveDuration, editConfig.trimStart + 0.1)}
                      max={effectiveDuration}
                      step={0.1}
                      value={safeTrimEnd}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEditConfig((prev) => ({ ...prev, trimEnd: val }));
                      }}
                      className="w-full waymark-range"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 space-y-3">
                  <h3 className="text-sm font-medium text-white">Orientation & Cover Frame</h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleRotate}
                      className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-white transition-colors cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Rotate ({editConfig.rotation}°)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({ ...prev, mirrored: !prev.mirrored }))
                      }
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                        editConfig.mirrored
                          ? 'bg-white text-[#141413]'
                          : 'bg-white/8 hover:bg-white/12 text-white'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      {editConfig.mirrored ? 'Mirrored' : 'Mirror Flip'}
                    </button>
                  </div>

                  {videoUrl && (
                    <button
                      type="button"
                      onClick={handleCaptureCoverFrame}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/15 hover:bg-white/8 text-xs font-medium text-white transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Set Current Frame as Journal Cover
                    </button>
                  )}
                </div>

                <div className="pt-4 border-t border-white/10 space-y-2.5">
                  <label htmlFor="studio-caption" className="block text-sm font-medium text-white">
                    Lower-Third Caption Overlay
                  </label>
                  <input
                    id="studio-caption"
                    type="text"
                    maxLength={SCHEMA_LIMITS.CAPTION_MAX}
                    value={editConfig.captionText}
                    onChange={(e) =>
                      setEditConfig((prev) => ({ ...prev, captionText: e.target.value }))
                    }
                    placeholder="Optional title burned into exported video"
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/50"
                  />
                  <p className="text-xs text-white/45">
                    Appears neatly over the bottom edge along with your place and date.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'look' && (
              <div className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-white">Film Look Preset</h3>
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({
                          ...prev,
                          filterPreset: 'natural',
                          brightness: 100,
                          contrast: 100,
                          saturation: 100,
                        }))
                      }
                      className="text-xs text-white/55 hover:text-white cursor-pointer"
                    >
                      Reset look
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setEditConfig((prev) => ({ ...prev, filterPreset: preset }))
                        }
                        className={`py-2.5 px-3 rounded-xl text-xs font-medium text-left transition-colors cursor-pointer ${
                          editConfig.filterPreset === preset
                            ? 'bg-white text-[#141413]'
                            : 'bg-white/8 text-white/80 hover:bg-white/12'
                        }`}
                      >
                        {FILTER_PRESET_LABELS[preset]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-white/75 font-mono tabular-nums">
                      <span>Brightness</span>
                      <span>{editConfig.brightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      value={editConfig.brightness}
                      onChange={(e) =>
                        setEditConfig((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                      }
                      className="w-full waymark-range"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-white/75 font-mono tabular-nums">
                      <span>Contrast</span>
                      <span>{editConfig.contrast}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      value={editConfig.contrast}
                      onChange={(e) =>
                        setEditConfig((prev) => ({ ...prev, contrast: Number(e.target.value) }))
                      }
                      className="w-full waymark-range"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-white/75 font-mono tabular-nums">
                      <span>Saturation</span>
                      <span>{editConfig.saturation}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={editConfig.saturation}
                      onChange={(e) =>
                        setEditConfig((prev) => ({ ...prev, saturation: Number(e.target.value) }))
                      }
                      className="w-full waymark-range"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-white/10 space-y-4">
                  <h3 className="text-sm font-medium text-white">Speed & Audio</h3>
                  <div className="grid grid-cols-4 gap-2">
                    {SPEEDS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() =>
                          setEditConfig((prev) => ({ ...prev, playbackRate: spd }))
                        }
                        className={`py-2 rounded-lg font-mono text-xs font-medium transition-colors cursor-pointer ${
                          editConfig.playbackRate === spd
                            ? 'bg-white text-[#141413]'
                            : 'bg-white/8 text-white/75 hover:bg-white/12'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setEditConfig((prev) => ({ ...prev, muted: !prev.muted }))
                      }
                      aria-label={editConfig.muted ? 'Unmute audio' : 'Mute audio'}
                      className="w-9 h-9 rounded-lg bg-white/8 hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
                    >
                      {editConfig.muted ? (
                        <VolumeX className="w-4 h-4 text-[#D9381E]" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={editConfig.muted ? 0 : editConfig.volume}
                      onChange={(e) => {
                        const vol = Number(e.target.value);
                        setEditConfig((prev) => ({
                          ...prev,
                          volume: vol,
                          muted: vol === 0,
                        }));
                      }}
                      className="flex-1 waymark-range"
                    />
                    <span className="font-mono text-xs text-white/65 tabular-nums w-10 text-right">
                      {editConfig.muted ? '0%' : `${Math.round(editConfig.volume * 100)}%`}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'chapters' && (
              <div className="space-y-5">
                <form onSubmit={handleAddChapter} className="space-y-2.5">
                  <label htmlFor="new-chapter" className="block text-sm font-medium text-white">
                    Mark a moment at{' '}
                    <span className="font-mono text-amber-300 tabular-nums">
                      {formatTimecode(currentTime)}
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="new-chapter"
                      type="text"
                      maxLength={SCHEMA_LIMITS.CHAPTER_LABEL_MAX}
                      value={newChapterLabel}
                      onChange={(e) => setNewChapterLabel(e.target.value)}
                      placeholder="e.g., Honest check-in on habits"
                      className="flex-1 rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-white/50"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-xl bg-white text-[#141413] text-xs font-semibold hover:bg-white/90 transition-colors cursor-pointer shrink-0 flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </form>

                {chapters.length === 0 ? (
                  <p className="text-xs text-white/50 leading-relaxed pt-2">
                    No chapter markers yet. Scrub to a meaningful thought in your video and add a
                    marker so you can jump back to it months later.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/10">
                    {chapters.map((ch, idx) => (
                      <li
                        key={`${ch.timeSec}-${idx}`}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => seekTo(ch.timeSec)}
                          className="flex-1 text-left min-w-0 group cursor-pointer"
                        >
                          <span className="font-mono text-xs text-amber-300 tabular-nums">
                            {formatTimecode(ch.timeSec)}
                          </span>
                          <p className="text-sm text-white/90 group-hover:text-white truncate">
                            {ch.label}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveChapter(idx)}
                          aria-label={`Remove chapter ${ch.label}`}
                          className="p-2 rounded-lg text-white/45 hover:text-red-300 hover:bg-white/5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {activeTab === 'notes' && (
              <form onSubmit={(e) => void handleSaveNotes(e)} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="notes-title" className="block text-xs text-white/70">
                    Title
                  </label>
                  <input
                    id="notes-title"
                    type="text"
                    maxLength={SCHEMA_LIMITS.TITLE_MAX}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/50"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label htmlFor="notes-date" className="block text-xs text-white/70">
                      Date
                    </label>
                    <input
                      id="notes-date"
                      type="date"
                      value={recordedDate}
                      onChange={(e) => setRecordedDate(e.target.value)}
                      className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-white/50"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs text-white/70">Consistency (1–5)</label>
                    <div className="grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setConsistencyScore(s)}
                          className={`py-2 rounded-lg font-mono text-xs cursor-pointer ${
                            consistencyScore === s
                              ? 'bg-white text-[#141413] font-semibold'
                              : 'bg-white/8 text-white/70'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label htmlFor="notes-place" className="block text-xs text-white/70">
                      Place
                    </label>
                    <input
                      id="notes-place"
                      type="text"
                      list="studio-known-places"
                      maxLength={SCHEMA_LIMITS.PLACE_NAME_MAX}
                      value={placeName}
                      onChange={(e) => setPlaceName(e.target.value)}
                      className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/50"
                    />
                    <datalist id="studio-known-places">
                      {existingPlaces.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="notes-region" className="block text-xs text-white/70">
                      Region / Country
                    </label>
                    <input
                      id="notes-region"
                      type="text"
                      maxLength={SCHEMA_LIMITS.PLACE_REGION_MAX}
                      value={placeRegion}
                      onChange={(e) => setPlaceRegion(e.target.value)}
                      className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/50"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs text-white/70">Mood</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {MOODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMood(m)}
                        className={`py-1.5 px-2 rounded-lg text-xs cursor-pointer ${
                          mood === m
                            ? 'bg-white text-[#141413] font-semibold'
                            : 'bg-white/8 text-white/70 hover:text-white'
                        }`}
                      >
                        {MOOD_LABELS[m]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="notes-tags" className="block text-xs text-white/70">
                    Topics (comma-separated)
                  </label>
                  <input
                    id="notes-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="notes-reflection" className="block text-xs text-white/70">
                    Written reflection
                  </label>
                  <textarea
                    id="notes-reflection"
                    rows={4}
                    maxLength={SCHEMA_LIMITS.REFLECTION_MAX}
                    value={reflection}
                    onChange={(e) => setReflection(e.target.value)}
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/50 resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingNotes}
                  className="w-full py-2.5 rounded-xl bg-white text-[#141413] text-xs font-semibold hover:bg-white/90 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingNotes ? 'Saving Notes...' : 'Save Journal Details'}
                </button>

                {/* File metadata & archive/delete */}
                <div className="pt-4 border-t border-white/10 space-y-3">
                  <p className="text-xs text-white/45 font-mono">
                    {entry.fileName || 'Local clip'} · {formatBytes(entry.fileSizeBytes)}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleArchive()}
                      className="text-xs text-white/70 hover:text-white cursor-pointer"
                    >
                      {entry.isArchived ? 'Restore to feed' : 'Archive entry'}
                    </button>

                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="text-xs text-red-400 hover:text-red-300 cursor-pointer"
                      >
                        Delete permanently
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="text-xs text-white/60 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDelete()}
                          className="px-2.5 py-1 rounded-md bg-[#D9381E] text-white text-xs font-medium cursor-pointer"
                        >
                          {deleting ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </form>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
