/**
 * Decode a clip into small luma frames for `analyse_video` (pure maths in
 * videoAnalysis.ts).
 *
 * A hidden <video> is seeked at `rate` samples per second and each frame drawn
 * into a small canvas (160 px wide by default). Seeking, not playing: playback
 * drops frames when the page is busy, and the samples must fall at known times.
 * Same loading path as the Project panel's posters (crossOrigin + attachVideoSrc)
 * so a local-first blob ref and a media URL both decode, and the canvas is not
 * tainted for getImageData.
 */

import { attachVideoSrc, detachVideoSrc } from '@core/assets/local/localBlobSource';
import { lumaOfRgba } from './videoAnalysis';

export interface DecodedFrames {
  frames: Uint8Array[];
  times: number[];
  width: number;
  height: number;
  durationSec: number;
  rate: number;
}

/** Hard cap on samples, so a feature film at 30/s cannot pin the page. */
export const MAX_VIDEO_SAMPLES = 2400;
const META_TIMEOUT_MS = 15000;
const SEEK_TIMEOUT_MS = 5000;

function once(v: HTMLVideoElement, ok: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void): void => {
      clearTimeout(timer);
      v.removeEventListener(ok, onOk);
      v.removeEventListener('error', onErr);
      fn();
    };
    const onOk = (): void => done(resolve);
    const onErr = (): void => done(() => reject(new Error(v.error?.message || 'the video could not be decoded')));
    const timer = setTimeout(() => done(() => reject(new Error(`timed out waiting for ${ok}`))), ms);
    v.addEventListener(ok, onOk);
    v.addEventListener('error', onErr);
  });
}

export async function decodeVideoFrames(
  src: string,
  o: { rate: number; width?: number; startSec?: number; endSec?: number; signal?: AbortSignal },
): Promise<DecodedFrames> {
  if (typeof document === 'undefined') throw new Error('This environment cannot decode video.');
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.crossOrigin = 'anonymous';
  try {
    const meta = once(v, 'loadedmetadata', META_TIMEOUT_MS);
    attachVideoSrc(v, src);
    await meta;
    const durationSec = Number.isFinite(v.duration) ? v.duration : 0;
    if (!(durationSec > 0) || !v.videoWidth || !v.videoHeight) throw new Error('the file has no video track or no duration');

    const width = Math.max(16, Math.round(o.width ?? 160));
    const height = Math.max(8, Math.round((width * v.videoHeight) / v.videoWidth));
    const start = Math.max(0, Math.min(durationSec, o.startSec ?? 0));
    const end = Math.max(start, Math.min(durationSec, o.endSec ?? durationSec));
    let rate = o.rate;
    if ((end - start) * rate > MAX_VIDEO_SAMPLES) rate = MAX_VIDEO_SAMPLES / (end - start);

    const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) throw new Error('no 2D canvas to decode into');

    const frames: Uint8Array[] = [];
    const times: number[] = [];
    // The last frame sits just before the end: seeking to `duration` itself shows nothing on some decoders.
    const last = Math.max(start, end - 1 / 1000);
    for (let i = 0; ; i++) {
      const t = start + i / rate;
      if (t > last + 1e-9) break;
      if (o.signal?.aborted) throw new Error('cancelled');
      const seeked = once(v, 'seeked', SEEK_TIMEOUT_MS);
      v.currentTime = t;
      await seeked;
      ctx.drawImage(v, 0, 0, width, height);
      frames.push(lumaOfRgba(ctx.getImageData(0, 0, width, height).data, width, height));
      times.push(t);
    }
    return { frames, times, width, height, durationSec, rate };
  } finally {
    detachVideoSrc(v);
    v.removeAttribute('src');
    try { v.load(); } catch { /* ignore */ }
  }
}
