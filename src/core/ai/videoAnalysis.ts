/**
 * Motion, cuts, brightness and drift in a clip — the pure half of `analyse_video`.
 *
 * The decode (videoDecode.ts) seeks a hidden <video> at `rate` samples per
 * second and hands this module small luma frames; everything here is maths on
 * arrays, so it is tested on synthetic frames whose answer is known exactly
 * (a cut is a cut, a square that moves 3 px a sample drifts 3·rate px/s).
 *
 * Units: luma and motion are 0–255; times are seconds from the clip's start;
 * drift is px/s AT THE SAMPLE SIZE (the result says what that size is).
 */

/** One decoded sample: luma, row-major, `w × h`. */
export type LumaFrame = Uint8Array | Float32Array | readonly number[];

/** Rec.601 luma of an RGBA buffer (what `getImageData` returns). */
export function lumaOfRgba(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = Math.round(0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!);
  }
  return out;
}

export function meanLuma(f: LumaFrame): number {
  if (!f.length) return 0;
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i]!;
  return s / f.length;
}

/** Mean absolute difference between two frames of the same size, 0–255. */
export function frameDifference(a: LumaFrame, b: LumaFrame): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.abs(a[i]! - b[i]!);
  return s / n;
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface CutOptions {
  /** Samples either side that form the neighbourhood (default: one second's worth). */
  radius?: number;
  /** A cut stands this many times above the neighbourhood's median. */
  ratio?: number;
  /** ...and at least this high in absolute terms (0–255), so noise on a still shot is not a cut. */
  minDiff?: number;
}

/**
 * Sample indices where the difference spikes far above its neighbourhood.
 *
 * Local, not global: a handheld shot has a high difference all the time and a
 * locked-off one a low one, and a single threshold finds every frame of the
 * first or no cut in the second. The neighbourhood excludes the sample itself
 * and its immediate neighbours (a cut between two samples can spill into one).
 */
export function findCutIndices(motion: readonly number[], opts: CutOptions = {}): number[] {
  const radius = Math.max(2, opts.radius ?? 6);
  const ratio = opts.ratio ?? 3;
  const minDiff = opts.minDiff ?? 12;
  const out: number[] = [];
  for (let i = 1; i < motion.length; i++) {
    const v = motion[i]!;
    if (v < minDiff) continue;
    if (v < (motion[i - 1] ?? 0) || v < (motion[i + 1] ?? 0)) continue; // a local peak only
    const hood: number[] = [];
    for (let j = Math.max(1, i - radius); j <= Math.min(motion.length - 1, i + radius); j++) {
      if (Math.abs(j - i) > 1) hood.push(motion[j]!);
    }
    const base = median(hood);
    if (v >= Math.max(minDiff, base * ratio)) out.push(i);
  }
  return out;
}

/** Box-downsample a frame by an integer factor. */
function downsample(f: LumaFrame, w: number, h: number, k: number): { f: Float32Array; w: number; h: number } {
  const dw = Math.max(1, Math.floor(w / k));
  const dh = Math.max(1, Math.floor(h / k));
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let s = 0;
      for (let yy = 0; yy < k; yy++) for (let xx = 0; xx < k; xx++) s += f[(y * k + yy) * w + x * k + xx]!;
      out[y * dw + x] = s / (k * k);
    }
  }
  return { f: out, w: dw, h: dh };
}

/** Mean |prev(x - dx, y - dy) - cur(x, y)| over the overlap; Infinity when the overlap is too small. */
function shiftCost(prev: LumaFrame, cur: LumaFrame, w: number, h: number, dx: number, dy: number): number {
  const x0 = Math.max(0, dx), x1 = Math.min(w, w + dx);
  const y0 = Math.max(0, dy), y1 = Math.min(h, h + dy);
  const n = (x1 - x0) * (y1 - y0);
  if (n < (w * h) / 4) return Infinity;
  let s = 0;
  for (let y = y0; y < y1; y++) {
    const rc = y * w;
    const rp = (y - dy) * w;
    for (let x = x0; x < x1; x++) s += Math.abs(cur[rc + x]! - prev[rp + x - dx]!);
  }
  return s / n;
}

function bestShift(
  prev: LumaFrame, cur: LumaFrame, w: number, h: number,
  cx: number, cy: number, r: number,
): { dx: number; dy: number; cost: number } {
  let best = { dx: 0, dy: 0, cost: Infinity };
  for (let dy = cy - r; dy <= cy + r; dy++) {
    for (let dx = cx - r; dx <= cx + r; dx++) {
      const c = shiftCost(prev, cur, w, h, dx, dy);
      // Ties prefer the smaller move: a flat frame must read as still, not as drifting.
      if (c < best.cost - 1e-9 || (Math.abs(c - best.cost) <= 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))) {
        best = { dx, dy, cost: c };
      }
    }
  }
  return best;
}

/**
 * The dominant shift between two frames, px at the sample size: the content of
 * `cur` sits `(dx, dy)` from where it was in `prev` (right and down positive).
 *
 * Coarse-to-fine global block matching: a ±`maxShift` search at quarter size,
 * then ±2 px at full size around it. Cheap enough to run on every sample
 * (~0.4 M pixel compares for a 160×90 frame).
 */
export function estimateShift(prev: LumaFrame, cur: LumaFrame, w: number, h: number, maxShift = 16): { dx: number; dy: number } {
  if (w < 8 || h < 8) {
    const b = bestShift(prev, cur, w, h, 0, 0, Math.min(2, Math.floor(Math.min(w, h) / 4)));
    return { dx: b.dx, dy: b.dy };
  }
  const k = 4;
  const p = downsample(prev, w, h, k);
  const c = downsample(cur, w, h, k);
  // The three best coarse candidates are each refined: at quarter size a
  // repetitive texture can put the true shift second, and refining is cheap.
  const r = Math.max(1, Math.ceil(maxShift / k));
  const coarse: Array<{ dx: number; dy: number; cost: number }> = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) coarse.push({ dx, dy, cost: shiftCost(p.f, c.f, p.w, p.h, dx, dy) });
  }
  coarse.sort((a, b) => a.cost - b.cost || Math.abs(a.dx) + Math.abs(a.dy) - Math.abs(b.dx) - Math.abs(b.dy));
  let fine = { dx: 0, dy: 0, cost: Infinity };
  for (const cand of coarse.slice(0, 3)) {
    const f = bestShift(prev, cur, w, h, cand.dx * k, cand.dy * k, 2);
    if (f.cost < fine.cost - 1e-9) fine = f;
  }
  // The fine search may wander off a flat frame; a zero shift that is as good wins.
  const still = shiftCost(prev, cur, w, h, 0, 0);
  if (still <= fine.cost + 1e-9) return { dx: 0, dy: 0 };
  return { dx: fine.dx, dy: fine.dy };
}

export interface MotionPeak {
  /** Window start and end, seconds. */
  start: number;
  end: number;
  /** Mean motion inside it, 0–255. */
  motion: number;
}

/**
 * The `count` busiest non-overlapping windows of `windowSec`, by mean motion.
 * Greedy: the best window first, then the best one that does not overlap it, etc.
 */
export function topMotionWindows(
  motion: readonly number[], times: readonly number[], windowSec = 1, count = 5, cutIdx: ReadonlySet<number> = new Set(),
): MotionPeak[] {
  const cands: MotionPeak[] = [];
  for (let i = 0; i < times.length; i++) {
    const start = times[i]!;
    const end = start + windowSec;
    let s = 0, n = 0;
    for (let j = i; j < times.length && times[j]! < end - 1e-9; j++) {
      // A cut is a change of shot, not motion in the picture; it is reported in `cuts`.
      if (j === 0 || cutIdx.has(j)) continue;
      s += motion[j]!;
      n++;
    }
    if (n) cands.push({ start, end, motion: s / n });
  }
  cands.sort((a, b) => b.motion - a.motion || a.start - b.start);
  const out: MotionPeak[] = [];
  for (const c of cands) {
    if (out.length >= count) break;
    if (out.some((o) => c.start < o.end - 1e-9 && o.start < c.end - 1e-9)) continue;
    out.push(c);
  }
  return out;
}

export interface VideoAnalysis {
  durationSec: number;
  /** Samples per second actually used. */
  rate: number;
  /** The sample size every px value refers to. */
  sampleWidth: number;
  sampleHeight: number;
  /** Time of each sample, seconds. */
  times: number[];
  /** Mean absolute luma difference from the previous sample, 0–255 (0 for the first). */
  motion: number[];
  /** Times where a new shot starts. */
  cuts: number[];
  brightness: { overall: number; samples: number[] };
  /** Drift per sample in px/s at the sample size (right / down positive); 0 at a cut. `overall` is the median. */
  direction: { dx: number[]; dy: number[]; overall: { dx: number; dy: number } };
  /** Top 5 one-second windows by motion, non-overlapping, busiest first. */
  peaks: MotionPeak[];
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The whole analysis from decoded luma frames. */
export function analyseFrames(
  frames: readonly LumaFrame[], times: readonly number[], w: number, h: number, rate: number, durationSec: number,
): VideoAnalysis {
  const motion = frames.map((f, i) => (i === 0 ? 0 : frameDifference(frames[i - 1]!, f)));
  const cutIdx = findCutIndices(motion, { radius: Math.max(2, Math.round(rate)) });
  const cutSet = new Set(cutIdx);
  const dx: number[] = [];
  const dy: number[] = [];
  const maxShift = Math.max(4, Math.round(w / 10));
  frames.forEach((f, i) => {
    if (i === 0 || cutSet.has(i)) { dx.push(0); dy.push(0); return; }
    const dt = times[i]! - times[i - 1]!;
    const s = estimateShift(frames[i - 1]!, f, w, h, maxShift);
    dx.push(dt > 0 ? r2(s.dx / dt) : 0);
    dy.push(dt > 0 ? r2(s.dy / dt) : 0);
  });
  const moving = dx.map((_, i) => i).filter((i) => i > 0 && !cutSet.has(i));
  const brightness = frames.map(meanLuma);
  return {
    durationSec: r3(durationSec),
    rate,
    sampleWidth: w,
    sampleHeight: h,
    times: times.map(r3),
    motion: motion.map(r2),
    cuts: cutIdx.map((i) => r3(times[i]!)),
    brightness: { overall: r2(brightness.length ? brightness.reduce((a, b) => a + b, 0) / brightness.length : 0), samples: brightness.map(r2) },
    direction: { dx, dy, overall: { dx: r2(median(moving.map((i) => dx[i]!))), dy: r2(median(moving.map((i) => dy[i]!))) } },
    peaks: topMotionWindows(motion, times, 1, 5, cutSet).map((p) => ({ start: r3(p.start), end: r3(p.end), motion: r2(p.motion) })),
  };
}
