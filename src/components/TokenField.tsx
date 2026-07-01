import type { Ref } from "react";
import { useToken } from "../context/TokenContext.tsx";

/**
 * Admin-only, write-capable token entry. The token is held in memory only
 * (TokenContext) — never persisted to storage, never echoed beyond the request
 * Authorization header. The field is clearly labeled and warns that the token
 * must be re-entered each session and that changes apply on the next refresh.
 */
export function TokenField({ inputRef }: { inputRef?: Ref<HTMLInputElement> }) {
  const { token, setToken, clearToken, hasToken } = useToken();

  return (
    <div className="token-field" role="group" aria-label="Admin authentication">
      <p className="token-field__warning">
        <strong>Admin only.</strong> Paste a <strong>write-capable</strong>{" "}
        fine-grained PAT (Contents: read &amp; write on this repo, short expiry).
        It is kept in memory only — never stored — so you’ll re-enter it each
        session. Saved changes apply on the next data refresh.
      </p>
      <label className="token-field__label">
        GitHub token
        <input
          ref={inputRef}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="github_pat_…"
        />
      </label>
      {hasToken && (
        <button type="button" className="btn btn--ghost" onClick={clearToken}>
          Clear token
        </button>
      )}
    </div>
  );
}
