/**
 * The request URLs below are the ones Electron 44.4.3 actually delivered to
 * `protocol.handle('local-file', …)` (probed with net.fetch), not guesses.
 */

import { localFileContentType, localFileCorsOrigin, localFileUrlToPath, parseByteRange } from './localFileUrl';

describe('parseByteRange', () => {
  it('reads open, closed and suffix ranges, clamped to the file', () => {
    expect(parseByteRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 });
    expect(parseByteRange('bytes=100-199', 1000)).toEqual({ start: 100, end: 199 });
    expect(parseByteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
  });
  it('no header or an unusable one → the whole file; past the end → 416', () => {
    expect(parseByteRange(null, 1000)).toBeNull();
    expect(parseByteRange('bytes=0-1,5-9', 1000)).toBeNull();
    expect(parseByteRange('bytes=1000-', 1000)).toBe('unsatisfiable');
  });
  it('types media by extension', () => {
    expect(localFileContentType('C:/a/clip.MP4')).toBe('video/mp4');
    expect(localFileContentType('/x/y.mp3')).toBe('audio/mpeg');
    expect(localFileContentType('/x/y.bin')).toBe('application/octet-stream');
  });
});

describe('localFileCorsOrigin', () => {
  const dev = 'http://localhost:5173';
  it('lets the app’s own pages read the bytes (dev server, packaged file:// page)', () => {
    expect(localFileCorsOrigin('http://localhost:5173', dev)).toBe('http://localhost:5173');
    expect(localFileCorsOrigin('null', dev)).toBe('null');
  });
  it('gives any other origin, and a same-origin load, no header', () => {
    expect(localFileCorsOrigin('https://example.com', dev)).toBeNull();
    expect(localFileCorsOrigin('http://localhost:5199', dev)).toBeNull();
    expect(localFileCorsOrigin(null, dev)).toBeNull();
  });
});

describe('localFileUrlToPath', () => {
  it('recovers the drive Chromium moved into the host (local-file://C:/… → local-file://C/…)', () => {
    expect(localFileUrlToPath('local-file://C/Users/x/a%20b.mp4', 'win32')).toBe('C:\\Users\\x\\a b.mp4');
  });

  it('accepts the triple-slash form', () => {
    expect(localFileUrlToPath('local-file:///C:/Users/x/a%20b.mp4', 'win32')).toBe('C:\\Users\\x\\a b.mp4');
    expect(localFileUrlToPath('local-file:///D:', 'win32')).toBe('D:\\');
  });

  it('keeps a UNC share on Windows', () => {
    expect(localFileUrlToPath('local-file://nas/footage/a.mov', 'win32')).toBe('\\\\nas\\footage\\a.mov');
  });

  it('posix paths', () => {
    expect(localFileUrlToPath('local-file:///home/u/a%20b.mp4', 'darwin')).toBe('/home/u/a b.mp4');
    expect(localFileUrlToPath('local-file://host/home/u/a.mp4', 'linux')).toBeNull();
  });

  it('refuses other schemes and malformed input', () => {
    expect(localFileUrlToPath('file:///C:/a.mp4', 'win32')).toBeNull();
    expect(localFileUrlToPath('not a url', 'win32')).toBeNull();
    expect(localFileUrlToPath('local-file:///C:/%E0%A4%A', 'win32')).toBeNull();
  });
});
