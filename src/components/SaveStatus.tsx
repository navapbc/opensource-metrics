export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "success"; commitUrl: string }
  | { kind: "error"; message: string };

/**
 * Persistent status region for the most-recent save. In-progress → success
 * (with a link to the commit and a note that changes apply after the reclassify
 * run, D1) → specific error with an implied retry (the edits remain in place).
 */
export function SaveStatus({ state }: { state: SaveState }) {
  if (state.kind === "idle") return null;

  return (
    <div
      className={`save-status save-status--${state.kind}`}
      role={state.kind === "error" ? "alert" : "status"}
      aria-live="polite"
    >
      {state.kind === "saving" && <span>Saving classifications…</span>}
      {state.kind === "success" && (
        <span>
          Saved.{" "}
          <a href={state.commitUrl} target="_blank" rel="noopener noreferrer">
            View commit
          </a>
          . Reported metrics update after the reclassify run completes (usually a
          minute or two).
        </span>
      )}
      {state.kind === "error" && (
        <span>
          Couldn’t save: {state.message}. Check the token’s scope (Contents:
          write) and try again.
        </span>
      )}
    </div>
  );
}
