/**
 * Save, and answer only once the project is on disk.
 *
 * Claude's `save_project` (src/hooks/mcpEditorOps.ts) runs the same Save
 * command the menu does. That command reports its outcome as a toast and
 * resolves `void` whether the write succeeded, failed or the user cancelled
 * the Save As dialog — so the MCP reply used to say "Saved" for all three, and
 * a client that read the project folder next could find nothing there yet.
 *
 * This waits for the three things a finished save means, in order:
 *   1. edits already sent are applied (the mirror is idle), so the file holds them;
 *   2. the Save command has finished — the engine's `saveProject` resolves only
 *      after its temp file was renamed over the target (engine_ctx.cpp
 *      `write_project`, `write_bundle`);
 *   3. `ProjectSaved` fired during that command. No event = nothing was written
 *      (cancelled or failed), and that is reported as an error, never as "Saved".
 *
 * Pure over its dependencies so it is testable without the editor.
 */

export interface ConfirmedSaveDeps {
  /** Resolves when no edit is still on its way to the engine. */
  settle(): Promise<void>;
  /** Run the editor's Save command; resolves when it has finished. */
  runSave(): Promise<void>;
  /** Subscribe to the "project written" event; returns the unsubscribe. */
  onSaved(fn: () => void): () => void;
  /** Where the current project lives now (file, bundle folder, or cloud id). */
  currentPath(): string | null;
}

export type ConfirmedSaveResult =
  | { ok: true; path: string | null }
  | { ok: false; message: string };

export async function confirmedSave(deps: ConfirmedSaveDeps): Promise<ConfirmedSaveResult> {
  await deps.settle();
  let saved = false;
  const off = deps.onSaved(() => { saved = true; });
  try {
    await deps.runSave();
  } catch (err) {
    return { ok: false, message: `Could not save: ${err instanceof Error ? err.message : String(err)}` };
  } finally {
    off();
  }
  if (!saved) {
    return {
      ok: false,
      message: 'The project was NOT saved: the write failed or the user cancelled the Save dialog. Nothing new is on disk.',
    };
  }
  return { ok: true, path: deps.currentPath() };
}
