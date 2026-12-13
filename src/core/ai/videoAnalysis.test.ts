/**
 * analyse_video's maths on synthetic frames whose answer is known exactly.
 */

import {
  analyseFrames, estimateShift, findCutIndices, frameDifference, lumaOfRgba, meanLuma, topMotionWindows,
} from './videoAnalysis';

const W = 64;
const H = 36;

/** A textured frame (deterministic noise) shifted by (ox, oy): pixel (x, y) shows texture (x - ox, y - oy). */
function texture(seed: number): (x: number, y: number) => number {
  // A seeded random grid (LCG), sampled with wraparound far larger than any frame:
  // a non-repeating texture with detail at every scale block matching sees.
  const N = 256;
  const grid = new Float32Array(N * N);
  let s = seed >>> 0;
  for (let i = 0; i < grid.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; grid[i] = s / 0xffffffff; }
  const at = (x: number, y: number): number => grid[(((y % N) + N) % N) * N + (((x % N) + N) % N)]!;
  return (x, y) => {
    // Fine noise plus a blurred (3×3 box over a 4-px lattice) coarse layer.
    const cx = Math.floor(x / 4), cy = Math.floor(y / 4);
    let coarse = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) coarse += at(cx + i + 100, cy + j + 100);
    const h = 40 + 120 * (coarse / 9) + 80 * at(x, y);
    return Math.max(0, Math.min(255, Math.round(h)));
  };
}
function frame(tex: (x: number, y: number) => number, ox = 0, oy = 0): Uint8Array {
  const f = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = tex(x - ox, y - oy);
  return f;
}
const flat = (v: number): Uint8Array => new Uint8Array(W * H).fill(v);

describe('luma and difference', () => {
  it('Rec.601 luma of RGBA', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    expect(Array.from(lumaOfRgba(px, 4, 1))).toEqual([76, 150, 29, 255]);
  });

  it('mean luma and mean absolute difference', () => {
    expect(meanLuma(flat(40))).toBe(40);
    expect(frameDifference(flat(10), flat(250))).toBe(240);
    expect(frameDifference(flat(10), flat(10))).toBe(0);
  });
});

describe('findCutIndices', () => {
  it('finds a spike far above its neighbourhood', () => {
    const m = [0, 2, 3, 2, 2, 3, 80, 3, 2, 2, 3, 2, 2];
    expect(findCutIndices(m)).toEqual([6]);
  });

  it('a busy handheld shot is not a string of cuts', () => {
    const m = [0, 30, 34, 29, 33, 31, 35, 30, 32, 33, 29, 31];
    expect(findCutIndices(m)).toEqual([]);
  });

  it('ignores a relative spike that is still tiny (sensor noise on a still shot)', () => {
    const m = [0, 0.2, 0.3, 0.2, 5, 0.2, 0.3, 0.2];
    expect(findCutIndices(m)).toEqual([]);
  });

  it('finds two cuts close together', () => {
    const m = [0, 2, 2, 2, 90, 2, 2, 2, 2, 70, 2, 2, 2, 2];
    expect(findCutIndices(m)).toEqual([4, 9]);
  });
});

describe('estimateShift', () => {
  const tex = texture(7);
  it.each([[3, 0], [-4, 0], [0, 2], [5, -3], [0, 0], [12, 0]])('recovers a shift of (%i, %i)', (dx, dy) => {
    const a = frame(tex, 0, 0);
    const b = frame(tex, dx, dy);
    expect(estimateShift(a, b, W, H, 16)).toEqual({ dx, dy });
  });

  it('a flat frame does not drift', () => {
    expect(estimateShift(flat(90), flat(90), W, H)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('topMotionWindows', () => {
  it('picks non-overlapping one-second windows, busiest first', () => {
    const rate = 4;
    const times = Array.from({ length: 40 }, (_, i) => i / rate);
    const motion = times.map((t) => (t >= 2 && t < 3 ? 50 : t >= 6 && t < 7 ? 30 : 1));
    const peaks = topMotionWindows(motion, times, 1, 5);
    expect(peaks[0]).toEqual({ start: 2, end: 3, motion: 50 });
    expect(peaks[1]).toEqual({ start: 6, end: 7, motion: 30 });
    expect(peaks).toHaveLength(5);
    for (let i = 0; i < peaks.length; i++) {
      for (let j = i + 1; j < peaks.length; j++) {
        expect(peaks[i]!.start >= peaks[j]!.end || peaks[j]!.start >= peaks[i]!.end).toBe(true);
      }
    }
  });
});

describe('analyseFrames', () => {
  it('a pan, a cut, then a still shot', () => {
    const rate = 6;
    const a = texture(1);
    const b = texture(2);
    const frames: Uint8Array[] = [];
    // 2 s panning right at 2 px/sample = 12 px/s, then a cut to a still, darker shot.
    for (let i = 0; i < 12; i++) frames.push(frame(a, 2 * i, 0));
    for (let i = 0; i < 12; i++) frames.push(frame((x, y) => Math.round(b(x, y) * 0.4)));
    const times = frames.map((_, i) => i / rate);
    const r = analyseFrames(frames, times, W, H, rate, 4);

    expect(r.cuts).toEqual([2]);
    expect(r.motion[0]).toBe(0);
    expect(r.motion.slice(13).every((m) => m === 0)).toBe(true);
    // The pan: 12 px/s right, no vertical drift.
    for (let i = 1; i < 12; i++) expect([r.direction.dx[i], r.direction.dy[i]]).toEqual([12, 0]);
    // Zero at the cut, still afterwards.
    expect(r.direction.dx[12]).toBe(0);
    expect(r.direction.dx.slice(13).every((v) => v === 0)).toBe(true);
    // Brightness: the second shot is darker.
    expect(r.brightness.samples[20]!).toBeLessThan(r.brightness.samples[5]! * 0.6);
    expect(r.brightness.overall).toBeCloseTo(
      r.brightness.samples.reduce((s, v) => s + v, 0) / r.brightness.samples.length, 1);
    // The busiest second is in the pan, not at the cut.
    expect(r.peaks[0]!.end).toBeLessThanOrEqual(2 + 1e-9);
    expect(r.sampleWidth).toBe(W);
    expect(r.times).toHaveLength(24);
  });
});
