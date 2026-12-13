import { SFX_ITEMS, renderSfxSamples, sfxWaveform, encodeWavPcm16, SFX_SAMPLE_RATE } from './sfxLibrary';

describe('sfxLibrary', () => {
  it('every item renders finite audio of its declared length, with real signal', () => {
    for (const it of SFX_ITEMS) {
      const s = renderSfxSamples(it.id);
      expect(s).not.toBeNull();
      const buf = s as Float32Array;
      expect(buf.length).toBe(Math.round(it.duration * SFX_SAMPLE_RATE));
      let peak = 0, sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = buf[i] ?? 0; expect(Number.isFinite(v)).toBe(true); peak = Math.max(peak, Math.abs(v)); sum += v * v; }
      expect(peak).toBeGreaterThan(0.2); // the ambient beds sit lower by design
      expect(peak).toBeLessThanOrEqual(1);
      expect(Math.sqrt(sum / buf.length)).toBeGreaterThan(0.01);
    }
  });

  it('is deterministic, and ids are unique', () => {
    expect(new Set(SFX_ITEMS.map((x) => x.id)).size).toBe(SFX_ITEMS.length);
    const a = renderSfxSamples('sfx-glitch') as Float32Array, b = renderSfxSamples('sfx-glitch') as Float32Array;
    expect(Array.from(a.slice(0, 200))).toEqual(Array.from(b.slice(0, 200)));
  });

  it('the families differ from each other (not one sound under several names)', () => {
    const shape = (id: string): number[] => sfxWaveform(id, 16) as number[];
    const dist = (p: number[], q: number[]): number => p.reduce((s, v, i) => s + Math.abs(v - (q[i] ?? 0)), 0);
    expect(dist(shape('sfx-whoosh-up'), shape('sfx-whoosh-low'))).toBeGreaterThan(0.5);
    expect(dist(shape('sfx-riser-short'), shape('sfx-downlifter'))).toBeGreaterThan(2);
    expect(dist(shape('sfx-impact-soft'), shape('sfx-braam'))).toBeGreaterThan(1);
  });

  it('a riser peaks at its end, an impact at its start', () => {
    const peakAt = (id: string): number => { const w = sfxWaveform(id, 20) as number[]; return w.indexOf(Math.max(...w)) / 20; };
    expect(peakAt('sfx-riser-long')).toBeGreaterThan(0.8);
    expect(peakAt('sfx-riser-short')).toBeGreaterThan(0.7);
    expect(peakAt('sfx-impact-hard')).toBeLessThan(0.15);
    expect(peakAt('sfx-downlifter')).toBeLessThan(0.3);
  });

  it('encodes a WAV with the right size', () => {
    const s = renderSfxSamples('sfx-bleep') as Float32Array;
    expect(encodeWavPcm16(s).byteLength).toBe(44 + s.length * 2);
  });
});
