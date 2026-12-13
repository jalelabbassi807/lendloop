// Reading a video clip in code (ffmpeg filters, no model): how much happens when (motion energy), where its own
// cuts are, how bright it is — so an edit can pick each shot's moment from the footage instead of guessing.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const cache = new Map();

/** Per-sample motion energy (mean absolute frame difference, 0–255) at `rate` samples per second, plus scene cuts. */
export function readVideo(file, ffmpeg, { rate = 10, cacheFile } = {}) {
  const key = `${file}|${fs.statSync(file).mtimeMs}|${rate}`;
  if (cache.has(key)) return cache.get(key);
  if (cacheFile && fs.existsSync(cacheFile)) {
    const c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (c.key === key) { cache.set(key, c); return c; }
  }
  // small grey frames: the mean of a frame difference is the motion; the frame's own mean its brightness (two passes,
  // so the two printed streams never interleave)
  const run = (vf) => { try { return execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', vf, '-f', 'null', '-'], { maxBuffer: 1 << 28 }).toString(); }
    catch (e) { const o = String(e.stdout ?? ''); if (!o) throw new Error(`Could not read ${file}: ${String(e.stderr ?? e.message).slice(0, 300)}`); return o; } };
  const series = (out) => { const rows = []; let t = null;
    for (const line of out.split(/\r?\n/)) { const m = line.match(/pts_time:([\d.]+)/); if (m) { t = +m[1]; continue; } const v = line.match(/YAVG=([\d.]+)/); if (v && t !== null) rows.push([t, +v[1]]); }
    return rows; };
  const mrows = series(run(`fps=${rate},scale=160:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`));
  const brows = series(run('fps=2,scale=160:-2,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-'));
  const times = mrows.map((r) => r[0]), motion = mrows.map((r) => r[1]), bright = brows.map((r) => r[1]);
  const duration = times.length ? times[times.length - 1] + 1 / rate : 0;
  // a cut: motion jumps far above its neighbourhood
  const cuts = [];
  for (let i = 2; i < motion.length - 2; i++) {
    const around = (motion[i - 2] + motion[i - 1] + motion[i + 1] + motion[i + 2]) / 4;
    if (motion[i] > 18 && motion[i] > around * 3) cuts.push(+times[i].toFixed(2));
  }
  const r = { key, file, rate, duration: +duration.toFixed(2), motion: motion.map((v) => +v.toFixed(2)), brightness: +(bright.reduce((p, q) => p + q, 0) / (bright.length || 1)).toFixed(1), cuts };
  cache.set(key, r);
  if (cacheFile) { try { fs.writeFileSync(cacheFile, JSON.stringify(r)); } catch { /* cache only */ } }
  return r;
}

/** The start of the `len`-second window with the most motion, avoiding windows already used and the clip's own cuts. */
export function bestWindow(info, len, used = [], { margin = 0.15 } = {}) {
  const { motion, rate, duration, cuts } = info, n = Math.max(1, Math.round(len * rate));
  if (duration <= len + margin * 2) return 0;
  let best = null;
  for (let i = Math.round(margin * rate); i + n <= motion.length - Math.round(margin * rate); i++) {
    const s = i / rate, e = s + len;
    if (used.some(([a, b]) => s < b && e > a)) continue;
    if (cuts.some((c) => c > s + 0.05 && c < e - 0.05)) continue; // a shot never contains the clip's own cut
    let sum = 0; for (let k = i; k < i + n; k++) sum += motion[k];
    const score = sum / n;
    if (!best || score > best.score) best = { s, score };
  }
  // everything overlaps: the least-used part
  return best ? +best.s.toFixed(2) : +Math.max(0, Math.min(duration - len, (used.at(-1)?.[1] ?? 0))).toFixed(2);
}

/** A short summary for a reader: the busiest moments (1 s windows), quiet stretches, cuts. */
export function summarize(info, top = 5) {
  const { motion, rate } = info, n = rate, wins = [];
  for (let i = 0; i + n <= motion.length; i += Math.max(1, Math.round(rate / 2))) { let s = 0; for (let k = i; k < i + n; k++) s += motion[k]; wins.push({ at: +(i / rate).toFixed(1), motion: +(s / n).toFixed(1) }); }
  const peaks = [];
  for (const w of [...wins].sort((p, q) => q.motion - p.motion)) { if (peaks.every((p) => Math.abs(p.at - w.at) >= 1)) peaks.push(w); if (peaks.length >= top) break; }
  const curve = [];
  for (let i = 0; i < motion.length; i += Math.round(rate / 2)) { const sl = motion.slice(i, i + Math.round(rate / 2)); curve.push(+(sl.reduce((p, q) => p + q, 0) / sl.length).toFixed(1)); }
  return { duration: info.duration, brightness: info.brightness, cuts: info.cuts, peaks, motionPerHalfSecond: curve };
}
