/**
 * Song structure on top of the beat grid: loudness over time, bar starts,
 * sections, the drop and the loudest 30 seconds.
 *
 * `analyseAudio` says WHEN the beats fall; this says which of them matter. A
 * cut on beat 3 of a bar reads as a mistake where the same cut on the downbeat
 * reads as intent, and a 30-second social cut taken from the intro is the wrong
 * 30 seconds. Pure like the rest of the package: PCM and numbers in, numbers out.
 *
 * Every time is SECONDS from the start of the buffer.
 */

/** Window of the loudness curve, seconds. */
export const ENERGY_WINDOW_SEC = 0.5;
/** The quietest value the loudness curve reports (digital silence), dBFS. */
export const ENERGY_FLOOR_DB = -100;

export interface AudioStructure {
  /** RMS loudness per {@link ENERGY_WINDOW_SEC} window, dBFS (0 = full scale, floor -100). */
  energy: number[];
  /** Beat times where a bar starts (4/4 assumed). */
  downbeats: number[];
  /** Section starts: every 8 bars, plus energy changes (snapped to a downbeat when there is a grid). */
  phrases: number[];
  /** Start of the largest sustained loudness rise, or null when nothing rises clearly. */
  drop: number | null;
  /** Start of the 30 s window with the highest mean energy (a downbeat when there is a grid). */
  loudest30: number;
}

/**
 * RMS loudness per window across all channels, dBFS.
 *
 * Mean square over every channel's samples in the window (a hard-panned part is
 * still loud), then 10·log10. Clamped at {@link ENERGY_FLOOR_DB} so silence is a
 * number, not -Infinity.
 */
export function energyCurve(
  channels: readonly Float32Array[],
  sampleRate: number,
  windowSec = ENERGY_WINDOW_SEC,
): number[] {
  const n = channels[0]?.length ?? 0;
  if (n === 0 || sampleRate <= 0 || channels.length === 0) return [];
  const win = Math.max(1, Math.round(sampleRate * windowSec));
  const count = Math.ceil(n / win);
  const out: number[] = new Array(count);
  for (let w = 0; w < count; w++) {
    const from = w * win;
    const to = Math.min(n, from + win);
    let sum = 0;
    for (const ch of channels) {
      for (let i = from; i < to; i++) {
        const v = ch[i] ?? 0;
        sum += v * v;
      }
    }
    const ms = sum / Math.max(1, (to - from) * channels.length);
    const db = ms > 0 ? 10 * Math.log10(ms) : ENERGY_FLOOR_DB;
    out[w] = Math.max(ENERGY_FLOOR_DB, db);
  }
  return out;
}

/** Strongest envelope value within ±2 frames of `t` (a beat grid is quantised to the hop). */
function strengthAt(envelope: Float32Array, envelopeHz: number, t: number): number {
  const c = Math.round(t * envelopeHz);
  let best = 0;
  for (let i = Math.max(0, c - 2); i <= Math.min(envelope.length - 1, c + 2); i++) {
    if (envelope[i]! > best) best = envelope[i]!;
  }
  return best;
}

/**
 * Bar starts: of the `beatsPerBar` possible phases, the one whose beats collect
 * the most onset strength. Bar ones carry the kick and the accents, so the phase
 * that lands on them out-scores the other three. Ties keep the earliest phase.
 */
export function pickDownbeats(
  beats: readonly number[],
  envelope: Float32Array,
  envelopeHz: number,
  beatsPerBar = 4,
): number[] {
  if (beats.length === 0 || envelopeHz <= 0 || envelope.length === 0) return [];
  const sums = new Array<number>(beatsPerBar).fill(0);
  const counts = new Array<number>(beatsPerBar).fill(0);
  beats.forEach((t, i) => {
    sums[i % beatsPerBar]! += strengthAt(envelope, envelopeHz, t);
    counts[i % beatsPerBar]! += 1;
  });
  let phase = 0;
  let best = -Infinity;
  for (let p = 0; p < beatsPerBar; p++) {
    // A mean, not a sum: phase 0 can hold one beat more than phase 3.
    const mean = counts[p]! > 0 ? sums[p]! / counts[p]! : -Infinity;
    if (mean > best * (1 + 1e-6) + 1e-12) { best = mean; phase = p; }
  }
  return beats.filter((_, i) => i % beatsPerBar === phase);
}

function mean(xs: readonly number[], from: number, to: number): number {
  const lo = Math.max(0, from);
  const hi = Math.min(xs.length, to);
  if (hi <= lo) return NaN;
  let s = 0;
  for (let i = lo; i < hi; i++) s += xs[i]!;
  return s / (hi - lo);
}

/**
 * Per window boundary, how much louder the next `spanSec` is than the previous
 * `spanSec` (dB). Positive = a rise, negative = a fall; NaN where a side is empty.
 */
function stepCurve(energy: readonly number[], spanSec: number, windowSec: number): number[] {
  const span = Math.max(1, Math.round(spanSec / windowSec));
  return energy.map((_, i) => (i === 0 ? NaN : mean(energy, i, i + span) - mean(energy, i - span, i)));
}

function nearest(t: number, grid: readonly number[]): number | null {
  let best: number | null = null;
  for (const g of grid) if (best === null || Math.abs(g - t) < Math.abs(best - t)) best = g;
  return best;
}

/** Snap to the nearest grid time if it is within `tol`, else keep `t`. */
function snap(t: number, grid: readonly number[], tol: number): number {
  const g = nearest(t, grid);
  return g !== null && Math.abs(g - t) <= tol ? g : t;
}

export interface StructureOptions {
  windowSec?: number;
  /** A loudness step this big (dB, between the 4 s either side) starts a section. */
  sectionStepDb?: number;
  /** A rise must be at least this big (dB) to be a drop. */
  dropMinDb?: number;
  /** Bars per phrase on the grid. */
  barsPerPhrase?: number;
}

/**
 * Structure from the loudness curve and the beat grid.
 *
 * `beats`/`envelope`/`envelopeHz` are `analyseAudio`'s; with no beats there are
 * no downbeats, sections come from loudness alone, and nothing is snapped.
 */
export function analyseStructure(
  channels: readonly Float32Array[],
  sampleRate: number,
  beats: readonly number[],
  envelope: Float32Array,
  envelopeHz: number,
  opts: StructureOptions = {},
): AudioStructure {
  const windowSec = opts.windowSec ?? ENERGY_WINDOW_SEC;
  const stepDb = opts.sectionStepDb ?? 6;
  const dropMinDb = opts.dropMinDb ?? 6;
  const barsPerPhrase = opts.barsPerPhrase ?? 8;

  const energy = energyCurve(channels, sampleRate, windowSec);
  const durationSec = sampleRate > 0 ? (channels[0]?.length ?? 0) / sampleRate : 0;
  const downbeats = pickDownbeats(beats, envelope, envelopeHz);
  const beatSec = beats.length > 1 ? (beats[beats.length - 1]! - beats[0]!) / (beats.length - 1) : 0;
  const barSec = beatSec * 4;

  // ── sections ──
  const steps = stepCurve(energy, 4, windowSec);
  const changes: number[] = [];
  for (let i = 1; i < steps.length; i++) {
    const s = Math.abs(steps[i]!);
    if (!(s >= stepDb)) continue;
    // Local maximum of the step size: one boundary per change, not one per window it spans.
    const prev = Math.abs(steps[i - 1] ?? NaN);
    const next = Math.abs(steps[i + 1] ?? NaN);
    if ((Number.isFinite(prev) && prev > s) || (Number.isFinite(next) && next >= s)) continue;
    changes.push(i * windowSec);
  }
  const phraseSet: number[] = [];
  if (downbeats.length) {
    for (let i = 0; i < downbeats.length; i += barsPerPhrase) phraseSet.push(downbeats[i]!);
    for (const c of changes) phraseSet.push(snap(c, downbeats, Math.max(barSec / 2, windowSec)));
  } else {
    phraseSet.push(0, ...changes);
  }
  phraseSet.sort((a, b) => a - b);
  const minGap = Math.max(1, barSec / 2);
  const phrases: number[] = [];
  for (const t of phraseSet) {
    if (!phrases.length || t - phrases[phrases.length - 1]! >= minGap) phrases.push(t);
  }

  // ── drop: the biggest rise sustained over the next 4 s ──
  let drop: number | null = null;
  let bestRise = dropMinDb;
  for (let i = 1; i < steps.length; i++) {
    const s = steps[i]!;
    if (s >= bestRise) { bestRise = s; drop = i * windowSec; }
  }
  if (drop !== null && downbeats.length) drop = snap(drop, downbeats, Math.max(beatSec, windowSec));

  // ── loudest 30 s: highest mean POWER (dB averaged would let a silent gap dominate) ──
  const power = energy.map((db) => 10 ** (db / 10));
  const prefix = [0];
  for (const p of power) prefix.push(prefix[prefix.length - 1]! + p);
  const span = Math.round(30 / windowSec);
  const meanFrom = (startSec: number): number => {
    const a = Math.max(0, Math.min(energy.length, Math.round(startSec / windowSec)));
    const b = Math.min(energy.length, a + span);
    return b > a ? (prefix[b]! - prefix[a]!) / (b - a) : -Infinity;
  };
  let loudest30 = 0;
  if (durationSec > 30) {
    const lastStart = durationSec - 30 + 1e-6;
    const candidates = downbeats.filter((t) => t <= lastStart);
    const starts = candidates.length ? candidates : energy.map((_, i) => i * windowSec).filter((t) => t <= lastStart);
    let best = -Infinity;
    for (const t of starts) {
      const m = meanFrom(t);
      if (m > best) { best = m; loudest30 = t; }
    }
  } else if (downbeats.length) {
    loudest30 = downbeats[0]!;
  }

  return { energy, downbeats, phrases, drop, loudest30 };
}
