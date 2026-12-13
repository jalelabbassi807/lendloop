/**
 * `local-file://` URL → absolute file path, for the protocol handler in main.
 *
 * `local-file` is not registered as a *standard* scheme, so Chromium parses it
 * as a non-special URL. Since Electron 33 (Chromium's "non-special scheme URLs"
 * work, breaking-changes.md "custom protocol URL handling on Windows") the
 * authority of such a URL is a real host/port, which changes what a Windows
 * path turns into. Measured on Electron 44.4.3:
 *
 *   local-file://C:/Users/x/a b.mp4    → request.url local-file://C/Users/x/a%20b.mp4
 *   local-file:///C:/Users/x/a%20b.mp4 → request.url unchanged
 *
 * The drive's colon is parsed as an empty port and dropped. The handler used
 * to strip the scheme and hand `C/Users/...` to `file://`, which resolves to
 * nothing. This accepts both shapes: a one-letter host on Windows is the drive.
 */

import path from 'node:path';

export function localFileUrlToPath(url: string, platform: NodeJS.Platform = process.platform): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'local-file:') return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (platform === 'win32') {
    // local-file://C/Users/... (the drive landed in the host)
    if (/^[A-Za-z]$/.test(parsed.hostname)) return path.win32.normalize(`${parsed.hostname}:${pathname}`);
    // local-file:///C:/Users/...
    const drive = /^\/([A-Za-z]:)(\/.*)?$/.exec(pathname);
    if (drive) return path.win32.normalize(`${drive[1]}${drive[2] ?? '\\'}`);
    // local-file://server/share/... (UNC)
    if (parsed.hostname) return path.win32.normalize(`\\\\${parsed.hostname}${pathname}`);
    return null;
  }
  if (parsed.hostname) return null;
  return path.posix.normalize(pathname);
}

/**
 * The `Access-Control-Allow-Origin` a `local-file://` response carries, or null
 * for none. The page reads these bytes with fetch (audio decode, waveforms)
 * from another origin — the dev server, or `null` from the packaged file://
 * page — so it needs the header; any other origin gets none.
 */
export function localFileCorsOrigin(requestOrigin: string | null, devServerUrl: string): string | null {
  if (requestOrigin === null) return null;
  if (requestOrigin === 'null') return 'null';
  try {
    return requestOrigin === new URL(devServerUrl).origin ? requestOrigin : null;
  } catch {
    return null;
  }
}

/**
 * A `Range: bytes=…` header against a file of `size` bytes → the inclusive byte span to send, or null when there is
 * no usable range (send the whole file), or 'unsatisfiable' (416). Chromium's media stack seeks with ranges: without
 * 206 answers a <video> on local-file:// cannot open an MP4 ("DEMUXER_ERROR_COULD_NOT_OPEN"). One range only.
 */
export function parseByteRange(header: string | null, size: number): { start: number; end: number } | null | 'unsatisfiable' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number, end: number;
  if (m[1] === '') { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return 'unsatisfiable';
  return { start, end };
}

/** The Content-Type for a local media file, by extension (the protocol answers with it so media elements sniff less). */
export function localFileContentType(filePath: string): string {
  const ext = filePath.toLowerCase().split('.').pop() ?? '';
  const map: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
  return map[ext] ?? 'application/octet-stream';
}
