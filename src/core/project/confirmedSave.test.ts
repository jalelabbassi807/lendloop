import { confirmedSave, type ConfirmedSaveDeps } from './confirmedSave';

/** A fake editor: an event bus with one listener slot and a Save that takes `writeMs`. */
function fake(opts: { emits: boolean; writeMs?: number; throws?: Error }) {
  const log: string[] = [];
  let listener: (() => void) | null = null;
  const deps: ConfirmedSaveDeps = {
    settle: async () => { log.push('settle'); },
    runSave: async () => {
      log.push('save:start');
      if (opts.throws) throw opts.throws;
      await new Promise((r) => setTimeout(r, opts.writeMs ?? 0));
      log.push('save:renamed');
      if (opts.emits) listener?.();
    },
    onSaved: (fn) => { listener = fn; return () => { listener = null; log.push('unsubscribed'); }; },
    currentPath: () => '/projects/Pack.motion',
  };
  return { deps, log, listening: () => listener !== null };
}

describe('confirmedSave', () => {
  it('answers only after the write finished, with the path', async () => {
    const f = fake({ emits: true, writeMs: 30 });
    const r = await confirmedSave(f.deps);
    expect(r).toEqual({ ok: true, path: '/projects/Pack.motion' });
    // Edits settle first; the answer comes after the rename, never before it.
    expect(f.log).toEqual(['settle', 'save:start', 'save:renamed', 'unsubscribed']);
    expect(f.listening()).toBe(false);
  });

  it('a Save that wrote nothing (cancelled dialog, failed write) is an error, not "Saved"', async () => {
    const f = fake({ emits: false });
    const r = await confirmedSave(f.deps);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/NOT saved/);
  });

  it('a throwing Save is reported and the listener is removed', async () => {
    const f = fake({ emits: true, throws: new Error('disk full') });
    const r = await confirmedSave(f.deps);
    expect(r).toEqual({ ok: false, message: 'Could not save: disk full' });
    expect(f.listening()).toBe(false);
  });
});
