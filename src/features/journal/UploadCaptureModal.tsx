import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  LocateFixed,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  createDefaultEditConfig,
  formatBytes,
  formatTimecode,
  getTodayLocalDateString,
  MOOD_LABELS,
  SCHEMA_LIMITS,
  type MoodOption,
} from '../../types/journal';
import {
  extractVideoMetadataAndPoster,
  saveVideoToVault,
  validateVideoFile,
} from '../../services/videoVault';
import { createJournalEntry, generateSafeDocId } from '../../services/journalService';

interface UploadCaptureModalProps {
  uid: string;
  existingPlaces: string[];
  onClose: () => void;
  onCreated: (entryId: string, openEditor: boolean) => void;
}

const MOODS: MoodOption[] = [
  'focused',
  'grateful',
  'reflective',
  'challenged',
  'energized',
  'calm',
];

export function UploadCaptureModal({
  uid,
  existingPlaces,
  onClose,
  onCreated,
}: UploadCaptureModalProps) {
  const [sourceTab, setSourceTab] = useState<'upload' | 'record'>('upload');

  // Selected or recorded video state
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoFileName, setVideoFileName] = useState('');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState('');
  const [processingVideo, setProcessingVideo] = useState(false);

  // Live camera recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Reflection & journal fields
  const [title, setTitle] = useState('');
  const [recordedDate, setRecordedDate] = useState(getTodayLocalDateString());
  const [placeName, setPlaceName] = useState('');
  const [placeRegion, setPlaceRegion] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [consistencyScore, setConsistencyScore] = useState(4);
  const [mood, setMood] = useState<MoodOption>('reflective');
  const [tagsInput, setTagsInput] = useState('');
  const [reflection, setReflection] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanup preview object URL and camera stream on unmount
  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    setCameraReady(false);
    setIsRecording(false);
  };

  const handleTabChange = (nextTab: 'upload' | 'record') => {
    setError(null);
    if (nextTab === 'upload') {
      stopCameraStream();
    }
    setSourceTab(nextTab);
  };

  const ingestVideoBlob = async (blob: Blob, name: string) => {
    setError(null);
    const check = validateVideoFile(blob, name);
    if (!check.valid) {
      setError(check.reason || 'Unsupported video file.');
      return;
    }

    setProcessingVideo(true);
    try {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      const nextUrl = URL.createObjectURL(blob);
      setVideoBlob(blob);
      setVideoFileName(name);
      setVideoPreviewUrl(nextUrl);

      if (!title.trim()) {
        const cleanBase = name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (cleanBase && cleanBase.length > 2 && !/^img|vid|pxl|mov/i.test(cleanBase)) {
          setTitle(cleanBase.slice(0, SCHEMA_LIMITS.TITLE_MAX));
        } else {
          setTitle(`Daily Check-In — ${recordedDate}`);
        }
      }

      const meta = await extractVideoMetadataAndPoster(blob);
      setDurationSec(meta.durationSec);
      setThumbnailDataUrl(meta.thumbnailDataUrl);
    } catch {
      setError('Could not inspect video metadata, but you can still save it.');
    } finally {
      setProcessingVideo(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void ingestVideoBlob(file, file.name);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void ingestVideoBlob(file, file.name);
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      mediaStreamRef.current = stream;
      setCameraReady(true);
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play();
      }
    } catch {
      setError('Camera or microphone permission was denied. You can upload a phone video instead.');
    }
  };

  const startRecording = () => {
    if (!mediaStreamRef.current) return;
    setError(null);
    recordedChunksRef.current = [];
    const preferredTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const mimeType = preferredTypes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const recorder = new MediaRecorder(
      mediaStreamRef.current,
      mimeType ? { mimeType } : undefined
    );
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };
    recorder.onstop = () => {
      const blob = new Blob(recordedChunksRef.current, { type: mimeType || 'video/webm' });
      const fileName = `waymark_${recordedDate}.webm`;
      stopCameraStream();
      void ingestVideoBlob(blob, fileName);
    };
    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setIsRecording(true);
    setRecordElapsedSec(0);
    recordTimerRef.current = window.setInterval(() => {
      setRecordElapsedSec((prev) => prev + 1);
    }, 1000);
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const captureCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        if (!placeName.trim()) {
          setPlaceName('Current Location');
        }
        setLocating(false);
      },
      () => {
        setError('Could not access GPS location. You can type your place name manually.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleSave = async (openEditorAfter: boolean) => {
    if (!videoBlob) {
      setError('Please upload a video from your device or record one first.');
      return;
    }
    if (!title.trim()) {
      setError('Please give this journal entry a short title.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const entryId = generateSafeDocId('entry');
      await saveVideoToVault(uid, entryId, videoBlob, videoFileName || 'journal_video.mp4');

      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      await createJournalEntry(uid, {
        entryId,
        title: title.trim(),
        reflection: reflection.trim(),
        recordedDate,
        placeName: placeName.trim(),
        placeRegion: placeRegion.trim(),
        latitude: coords?.lat,
        longitude: coords?.lng,
        consistencyScore,
        mood,
        tags: parsedTags,
        durationSec,
        fileName: videoFileName || 'journal_video.mp4',
        fileSizeBytes: videoBlob.size,
        mimeType: videoBlob.type || 'video/mp4',
        thumbnailDataUrl,
        editConfig: createDefaultEditConfig(durationSec),
        chapters: [],
      });

      stopCameraStream();
      onCreated(entryId, openEditorAfter);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save journal entry. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="bg-white w-full sm:max-w-4xl max-h-[94vh] sm:rounded-2xl rounded-t-3xl border border-[#E6E6E2] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E6E6E2] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="upload-modal-title" className="text-xl font-medium text-[#141413]">
              New Video Journal Entry
            </h2>
            <p className="text-xs text-[#5E5E5A]">
              Video stays private on your device · Notes & edits sync to your locked vault
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            aria-label="Close upload dialog"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#5E5E5A] hover:text-[#141413] hover:bg-[#F1F1EE] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Left Column: Video Source & Preview */}
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex p-1 rounded-xl bg-[#F1F1EE] border border-[#E6E6E2]">
                <button
                  type="button"
                  onClick={() => handleTabChange('upload')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sourceTab === 'upload'
                      ? 'bg-white text-[#141413] shadow-xs'
                      : 'text-[#5E5E5A] hover:text-[#141413]'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload from Phone
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange('record')}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sourceTab === 'record'
                      ? 'bg-white text-[#141413] shadow-xs'
                      : 'text-[#5E5E5A] hover:text-[#141413]'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  Record Camera
                </button>
              </div>

              {videoPreviewUrl ? (
                <div className="space-y-3">
                  <div className="aspect-video rounded-xl overflow-hidden bg-[#0B0B0C] border border-[#E6E6E2] relative">
                    <video
                      src={videoPreviewUrl}
                      controls
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#5E5E5A] gap-3">
                    <div className="truncate">
                      <span className="font-medium text-[#141413]">{videoFileName}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">{formatTimecode(durationSec)}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">
                        {formatBytes(videoBlob?.size || 0)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
                        setVideoBlob(null);
                        setVideoPreviewUrl(null);
                        setVideoFileName('');
                        setDurationSec(0);
                        setThumbnailDataUrl('');
                      }}
                      className="text-[#D9381E] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Replace video
                    </button>
                  </div>
                </div>
              ) : sourceTab === 'upload' ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-video rounded-xl border-2 border-dashed border-[#D6D6D0] bg-[#F9F9F8] hover:border-[#141413] transition-colors flex flex-col items-center justify-center p-6 text-center cursor-pointer"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*,.mp4,.mov,.webm,.m4v"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="w-12 h-12 rounded-xl bg-white border border-[#E6E6E2] flex items-center justify-center mb-3 text-[#141413]">
                    <Video className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-medium text-[#141413]">
                    Tap to choose a video from your phone or drop it here
                  </p>
                  <p className="text-xs text-[#5E5E5A] mt-1">
                    MP4, MOV, WebM, M4V · Stored privately in your local browser vault
                  </p>
                  {processingVideo && (
                    <p className="text-xs text-[#D9381E] mt-3 font-medium">
                      Reading duration and capturing cover frame...
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="aspect-video rounded-xl overflow-hidden bg-[#0B0B0C] border border-[#E6E6E2] relative flex items-center justify-center">
                    <video
                      ref={liveVideoRef}
                      muted
                      playsInline
                      className={`w-full h-full object-cover ${cameraReady ? 'block' : 'hidden'}`}
                    />
                    {!cameraReady && (
                      <div className="text-center p-6 space-y-3">
                        <Camera className="w-8 h-8 text-white/60 mx-auto" />
                        <p className="text-sm text-white/80">
                          Speak freely into your camera to record a private entry
                        </p>
                        <button
                          type="button"
                          onClick={() => void startCamera()}
                          className="px-4 py-2 rounded-lg bg-white text-[#141413] text-xs font-semibold hover:bg-white/90 transition-colors cursor-pointer"
                        >
                          Enable Camera & Microphone
                        </button>
                      </div>
                    )}
                    {isRecording && (
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/75 text-white font-mono text-xs tabular-nums">
                        REC {formatTimecode(recordElapsedSec)}
                      </div>
                    )}
                  </div>

                  {cameraReady && (
                    <div className="flex items-center justify-between">
                      {!isRecording ? (
                        <button
                          type="button"
                          onClick={startRecording}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D9381E] text-white text-xs font-semibold hover:bg-[#BF2F18] transition-colors cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          Start Recording
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#141413] text-white text-xs font-semibold hover:bg-[#2B2B29] transition-colors cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          Stop & Preview ({formatTimecode(recordElapsedSec)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={stopCameraStream}
                        className="text-xs text-[#5E5E5A] hover:text-[#141413] cursor-pointer"
                      >
                        Turn off camera
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Reflection notes below video on desktop */}
              <div className="space-y-1.5">
                <label htmlFor="entry-reflection" className="block text-xs font-medium text-[#141413]">
                  Written reflection (optional)
                </label>
                <textarea
                  id="entry-reflection"
                  rows={4}
                  maxLength={SCHEMA_LIMITS.REFLECTION_MAX}
                  value={reflection}
                  onChange={(e) => setReflection(e.target.value)}
                  placeholder="Key thoughts from this video—what went well today, where consistency slipped, and what matters tomorrow..."
                  className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors resize-none"
                />
              </div>
            </div>

            {/* Right Column: Metadata, Consistency & Place */}
            <div className="lg:col-span-6 space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="entry-title" className="block text-xs font-medium text-[#141413]">
                  Entry title
                </label>
                <input
                  id="entry-title"
                  type="text"
                  maxLength={SCHEMA_LIMITS.TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Staying consistent through a busy week"
                  className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="entry-date" className="block text-xs font-medium text-[#141413]">
                    Date recorded
                  </label>
                  <input
                    id="entry-date"
                    type="date"
                    value={recordedDate}
                    onChange={(e) => setRecordedDate(e.target.value)}
                    className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm font-mono text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#141413]">
                    Consistency rating (1–5)
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() => setConsistencyScore(score)}
                        className={`h-[42px] rounded-xl text-sm font-mono font-medium transition-colors cursor-pointer ${
                          consistencyScore === score
                            ? 'bg-[#141413] text-white'
                            : 'bg-[#F1F1EE] text-[#5E5E5A] hover:text-[#141413]'
                        }`}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Place / Location */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="entry-place" className="text-xs font-medium text-[#141413]">
                    Place recorded
                  </label>
                  <button
                    type="button"
                    onClick={captureCurrentLocation}
                    disabled={locating}
                    className="inline-flex items-center gap-1.5 text-xs text-[#5E5E5A] hover:text-[#141413] transition-colors cursor-pointer"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    {locating
                      ? 'Locating...'
                      : coords
                        ? `GPS ${coords.lat.toFixed(2)}, ${coords.lng.toFixed(2)}`
                        : 'Capture GPS'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    id="entry-place"
                    type="text"
                    list="waymark-known-places"
                    maxLength={SCHEMA_LIMITS.PLACE_NAME_MAX}
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="Place name (e.g., Home Desk, Lisbon)"
                    className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                  />
                  <datalist id="waymark-known-places">
                    {existingPlaces.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PLACE_REGION_MAX}
                    value={placeRegion}
                    onChange={(e) => setPlaceRegion(e.target.value)}
                    placeholder="City or Country (optional)"
                    className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {/* Mood Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#141413]">State of mind</label>
                <div className="grid grid-cols-3 gap-2">
                  {MOODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMood(m)}
                      className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        mood === m
                          ? 'bg-[#141413] text-white'
                          : 'bg-[#F1F1EE] text-[#5E5E5A] hover:text-[#141413]'
                      }`}
                    >
                      {MOOD_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tags */}
              <div className="space-y-1.5">
                <label htmlFor="entry-tags" className="block text-xs font-medium text-[#141413]">
                  Topics (comma-separated, up to 8)
                </label>
                <input
                  id="entry-tags"
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="morning routine, fitness, travel, focus"
                  className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413] focus:bg-white transition-colors"
                />
              </div>
            </div>
          </div>

          {error && (
            <p className="mt-5 text-sm text-[#D9381E]" role="alert">
              {error}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#E6E6E2] bg-[#F9F9F8] flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            disabled={saving || processingVideo || !videoBlob}
            onClick={() => void handleSave(false)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#D6D6D0] bg-white text-[#141413] text-sm font-medium hover:bg-[#F1F1EE] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save to Journal'}
          </button>
          <button
            type="button"
            disabled={saving || processingVideo || !videoBlob}
            onClick={() => void handleSave(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#D9381E] text-white text-sm font-semibold hover:bg-[#BF2F18] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
          >
            {saving ? 'Saving...' : 'Save & Open Video Editor'}
          </button>
        </div>
      </div>
    </div>
  );
}
