/**
 * Song structure, tested on synthesised signals whose answer is known exactly.
 */

import { analyseAudio } from './analyse';
import { analyseStructure, energyCurve, pickDownbeats, ENERGY_FLOOR_DB } from './structure';

const SR = 8000;

function rng(seed = 777): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff - 0.5;
  };
}

/** Noise whose amplitude follows `level(tSec)` (peak amplitude). */
function shapedNoise(seconds: number, level: (t: number) => number): Float32Array {
  const r = rng();
  const buf = new Float32Array(Math.round(SR * seconds));
  for (let i = 0; i < buf.length; i++) buf[i] = r() * 2 * level(i / SR);
  return buf;
}

/** A click track at `bpm`; every 4th click starting at beat `accentPhase` is 4x louder. */
function accentedClicks(bpm: number, seconds: number, accentPhase: number): Float32Array {
  const sr = 44100;
  const r = rng(99);
  const buf = new Float32Array(Math.round(sr * seconds));
  const period = (60 / bpm) * sr;
  const len = Math.round(sr * 0.02);
  for (let k = 0, t = 0; t < buf.length; k++, t += period) {
    const amp = k % 4 === accentPhase ? 1 : 0.25;
    const start = Math.round(t);
    for (let i = 0; i < len && start + i < buf.length; i++) buf[start + i] = r() * 2 * amp * (1 - i / len);
  }
  return buf;
}

describe('energyCurve', () => {
  it('reports RMS in dBFS per half second', () => {
    const sine = new Float32Array(SR * 2);
    for (let i = 0; i < sine.length; i++) sine[i] = Math.sin((2 * Math.PI * 440 * i) / SR);
    const e = energyCurve([sine], SR);
    expect(e).toHaveLength(4);
    // A full-scale sine has RMS 1/sqrt(2): -3.01 dBFS.
    for (const v of e) expect(v).toBeCloseTo(-3.01, 1);
  });

  it('reports silence at the floor, and averages channels as power', () => {
    const silent = new Float32Array(SR);
    expect(energyCurve([silent], SR)).toEqual([ENERGY_FLOOR_DB, ENERGY_FLOOR_DB]);
    const dc = new Float32Array(SR).fill(0.1);
    // One channel at 0.1 (-20 dB), one silent: mean square halves → -23.01 dB.
    expect(energyCurve([dc, silent], SR)[0]).toBeCloseTo(-23.01, 1);
  });

  it('is empty for no samples', () => {
    expect(energyCurve([new Float32Array(0)], SR)).toEqual([]);
  });
});

describe('pickDownbeats', () => {
  it('picks the phase of 4 whose beats carry the accents', () => {
    const hz = 100;
    const beats = Array.from({ length: 32 }, (_, i) => i * 0.5);
    const env = new Float32Array(16.5 * hz);
    beats.forEach((t, i) => { env[Math.round(t * hz)] = i % 4 === 2 ? 5 : 1; });
    const d = pickDownbeats(beats, env, hz);
    expect(d).toEqual(beats.filter((_, i) => i % 4 === 2));
  });

  it('finds the bar on a real accented click track', () => {
    const a = analyseAudio([accentedClicks(120, 16, 1)], 44100);
    expect(a.bpm).toBeGreaterThan(115);
    expect(a.bpm).toBeLessThan(125);
    const d = pickDownbeats(a.beats, a.envelope, a.envelopeHz);
    // Accents at 0.5 s + 2 s·k.
    for (const t of d) {
      const k = Math.round((t - 0.5) / 2);
      expect(Math.abs(t - (0.5 + 2 * k))).toBeLessThan(0.05);
    }
    expect(d.length).toBeGreaterThanOrEqual(7);
  });

  it('returns nothing without beats', () => {
    expect(pickDownbeats([], new Float32Array(10), 100)).toEqual([]);
  });
});

describe('analyseStructure', () => {
  const noBeats = { beats: [] as number[], env: new Float32Array(0), hz: 0 };

  it('finds the drop where a quiet intro turns loud', () => {
    const buf = shapedNoise(40, (t) => (t < 20 ? 0.03 : 0.6));
    const s = analyseStructure([buf], SR, noBeats.beats, noBeats.env, noBeats.hz);
    expect(s.drop).not.toBeNull();
    expect(Math.abs(s.drop! - 20)).toBeLessThanOrEqual(0.5);
    // The change is also a section start.
    expect(s.phrases.some((p) => Math.abs(p - 20) <= 0.5)).toBe(true);
    expect(s.phrases[0]).toBe(0);
  });

  it('has no drop in a steady signal, and no section changes', () => {
    const buf = shapedNoise(30, () => 0.3);
    const s = analyseStructure([buf], SR, noBeats.beats, noBeats.env, noBeats.hz);
    expect(s.drop).toBeNull();
    expect(s.phrases).toEqual([0]);
  });

  it('a fade-out is a section change but not a drop', () => {
    const buf = shapedNoise(30, (t) => (t < 15 ? 0.6 : 0.03));
    const s = analyseStructure([buf], SR, noBeats.beats, noBeats.env, noBeats.hz);
    expect(s.drop).toBeNull();
    expect(s.phrases.some((p) => Math.abs(p - 15) <= 0.5)).toBe(true);
  });

  it('puts loudest30 on the loud stretch', () => {
    const buf = shapedNoise(90, (t) => (t >= 40 && t < 70 ? 0.6 : 0.05));
    const s = analyseStructure([buf], SR, noBeats.beats, noBeats.env, noBeats.hz);
    expect(Math.abs(s.loudest30 - 40)).toBeLessThanOrEqual(0.5);
    expect(s.energy).toHaveLength(180);
  });

  it('snaps loudest30 and phrases to downbeats, 8 bars apart', () => {
    const hz = 100;
    // 120 BPM grid over 90 s with the accent on beat index 0.
    const beats = Array.from({ length: 180 }, (_, i) => i * 0.5);
    const env = new Float32Array(90 * hz);
    beats.forEach((t, i) => { env[Math.round(t * hz)] = i % 4 === 0 ? 5 : 1; });
    const buf = shapedNoise(90, (t) => (t >= 41 && t < 71 ? 0.6 : 0.05));
    const s = analyseStructure([buf], SR, beats, env, hz);
    expect(s.downbeats[1]).toBe(2);
    // The loud stretch starts at 41 s, which is not a downbeat; the answer is one.
    expect(s.downbeats).toContain(s.loudest30);
    expect(Math.abs(s.loudest30 - 41)).toBeLessThanOrEqual(2);
    // 8 bars at 2 s per bar = a phrase every 16 s.
    for (const t of [0, 16, 32, 48, 64, 80]) expect(s.phrases).toContain(t);
    // A drop a whole beat off any downbeat is reported where it is, not dragged onto the grid.
    expect(Math.abs(s.drop! - 41)).toBeLessThanOrEqual(0.5);
  });

  it('snaps a drop that is within a beat of a downbeat', () => {
    const hz = 100;
    const beats = Array.from({ length: 80 }, (_, i) => i * 0.5);
    const env = new Float32Array(40 * hz);
    beats.forEach((t, i) => { env[Math.round(t * hz)] = i % 4 === 0 ? 5 : 1; });
    const buf = shapedNoise(40, (t) => (t >= 20.3 ? 0.6 : 0.03));
    const s = analyseStructure([buf], SR, beats, env, hz);
    expect(s.drop).toBe(20);
  });
});
