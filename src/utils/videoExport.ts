import { computeCssFilter, type VideoEditConfig } from '../types/journal';

/**
 * Renders and exports a trimmed, color-graded, rotated, speed-adjusted, and captioned
 * video directly in the browser using HTML5 Canvas + Web Audio API + MediaRecorder.
 * Everything happens 100% locally on the user's device.
 */
export async function exportEditedVideo(
  sourceBlob: Blob,
  editConfig: VideoEditConfig,
  placeDateStamp: string,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support local video export via MediaRecorder.');
  }

  const objectUrl = URL.createObjectURL(sourceBlob);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.preload = 'auto';

  let audioCtx: AudioContext | null = null;
  let animationFrameId = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not load video for export.'));
    });

    const totalDuration = Number.isFinite(video.duration) ? video.duration : 0;
    const startSec = Math.max(0, Math.min(editConfig.trimStart, totalDuration));
    const endSec =
      editConfig.trimEnd > startSec && editConfig.trimEnd <= totalDuration
        ? editConfig.trimEnd
        : totalDuration;

    if (endSec - startSec <= 0.05) {
      throw new Error('Selected trim duration is too short to export.');
    }

    const rotated90 = editConfig.rotation === 90 || editConfig.rotation === 270;
    const rawW = video.videoWidth || 1280;
    const rawH = video.videoHeight || 720;
    const targetRawW = rotated90 ? rawH : rawW;
    const targetRawH = rotated90 ? rawW : rawH;

    // Cap exported resolution to 1080p equivalent for smooth browser encoding
    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(targetRawW, targetRawH));
    const outW = Math.max(320, Math.round((targetRawW * scale) / 2) * 2);
    const outH = Math.max(240, Math.round((targetRawH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    const canvasStream = canvas.captureStream(30);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Route audio through Web Audio API so volume & mute settings apply cleanly
    try {
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor && !editConfig.muted && editConfig.volume > 0) {
        audioCtx = new AudioContextCtor();
        const sourceNode = audioCtx.createMediaElementSource(video);
        const gainNode = audioCtx.createGain();
        gainNode.gain.value = editConfig.volume;
        const destination = audioCtx.createMediaStreamDestination();
        sourceNode.connect(gainNode);
        gainNode.connect(destination);
        for (const track of destination.stream.getAudioTracks()) {
          combinedTracks.push(track);
        }
      }
    } catch {
      // Proceed silently with video-only export if audio graph cannot attach
    }

    const outputStream = new MediaStream(combinedTracks);
    const preferredMimeTypes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType =
      preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    const recorder = new MediaRecorder(
      outputStream,
      mimeType ? { mimeType, videoBitsPerSecond: 3_500_000 } : undefined
    );

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const filterCss = computeCssFilter(editConfig);
    video.playbackRate = editConfig.playbackRate;
    video.muted = editConfig.muted;
    video.volume = editConfig.muted ? 0 : editConfig.volume;

    // Seek to trimStart before recording
    await new Promise<void>((resolve) => {
      const fallback = window.setTimeout(resolve, 1500);
      video.onseeked = () => {
        window.clearTimeout(fallback);
        resolve();
      };
      video.currentTime = startSec;
    });

    const recordedPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      };
      recorder.onerror = () => reject(new Error('Video export recording failed.'));
    });

    const drawFrame = () => {
      ctx.fillStyle = '#0B0B0C';
      ctx.fillRect(0, 0, outW, outH);

      ctx.save();
      ctx.filter = filterCss;
      ctx.translate(outW / 2, outH / 2);
      if (editConfig.rotation !== 0) {
        ctx.rotate((editConfig.rotation * Math.PI) / 180);
      }
      if (editConfig.mirrored) {
        ctx.scale(-1, 1);
      }
      const drawW = rotated90 ? outH : outW;
      const drawH = rotated90 ? outW : outH;
      ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      // Optional clean documentary lower-third caption overlay
      if (editConfig.captionText.trim().length > 0) {
        const grad = ctx.createLinearGradient(0, outH - 120, 0, outH);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.72)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, outH - 120, outW, 120);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `500 ${Math.max(16, Math.round(outH * 0.036))}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(editConfig.captionText.trim(), 28, outH - 44, outW - 56);

        if (placeDateStamp) {
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.font = `400 ${Math.max(12, Math.round(outH * 0.022))}px "JetBrains Mono", monospace`;
          ctx.fillText(placeDateStamp, 28, outH - 20, outW - 56);
        }
      }

      const elapsed = Math.max(0, video.currentTime - startSec);
      const totalSegment = Math.max(0.1, endSec - startSec);
      const pct = Math.min(99, Math.round((elapsed / totalSegment) * 100));
      onProgress?.(pct);

      if (video.currentTime >= endSec || video.ended) {
        video.pause();
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        return;
      }

      animationFrameId = requestAnimationFrame(drawFrame);
    };

    recorder.start(250);
    await video.play();
    animationFrameId = requestAnimationFrame(drawFrame);

    const blob = await recordedPromise;
    onProgress?.(100);
    return blob;
  } finally {
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
    if (audioCtx) {
      void audioCtx.close();
    }
  }
}
