// Choosing moments in a clip from its analysis (Premation analyse_video: motion per sample, cuts, rate, duration).
// Pure functions: the reading itself is done by Premation (server.mjs videoInfo), not here.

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
