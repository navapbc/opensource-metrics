import { useCallback, useEffect, useRef, useState } from "react";
import { useResource } from "../hooks/useResource.ts";
import { loadContributors } from "../lib/data.ts";
import { useToken } from "../context/TokenContext.tsx";
import { resolveEffective } from "../lib/classify.ts";
import { DASHBOARD_REPO } from "../lib/base.ts";
import {
  getAuthenticatedLogin,
  getOverridesFile,
  saveOverrides,
} from "../lib/github.ts";
import { Loading } from "../components/states/Loading.tsx";
import { EmptyState } from "../components/states/EmptyState.tsx";
import { ErrorState } from "../components/states/ErrorState.tsx";
import { TokenField } from "../components/TokenField.tsx";
import { ContributorTable } from "../components/ContributorTable.tsx";
import { SaveStatus, type SaveState } from "../components/SaveStatus.tsx";
import type { ToggleValue } from "../components/ClassificationToggle.tsx";
import type { Classification, Contributor } from "../types.ts";

export function Admin() {
  const resource = useResource(loadContributors);
  if (resource.status === "loading") return <Loading label="Loading contributors…" />;
  if (resource.status === "empty") return <EmptyState />;
  if (resource.status === "error") return <ErrorState error={resource.error} />;
  return <AdminPanel contributors={resource.data} />;
}

function toClassification(value: ToggleValue): Classification | null {
  return value === "unset" ? null : value;
}

function AdminPanel({ contributors }: { contributors: Contributor[] }) {
  const { token, hasToken } = useToken();
  const tokenInputRef = useRef<HTMLInputElement>(null);

  // Authoritative overrides (login -> classification) + blob sha, loaded live
  // from the dashboard repo. Until it loads we fall back to the committed
  // override values already baked into contributors.json.
  const [committedOverrides, setCommittedOverrides] = useState<Record<string, Classification> | null>(null);
  const [edits, setEdits] = useState<Record<string, ToggleValue>>({});
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });

  useEffect(() => {
    let active = true;
    getOverridesFile(DASHBOARD_REPO, token || null)
      .then((file) => {
        if (active) setCommittedOverrides(file.overrides.contributors);
      })
      .catch(() => {
        // Non-fatal: keep the committed contributors.json values as the base.
        if (active) setCommittedOverrides(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const baseOverrideOf = useCallback(
    (login: string): Classification | null => {
      if (committedOverrides) return committedOverrides[login] ?? null;
      return contributors.find((c) => c.login === login)?.override ?? null;
    },
    [committedOverrides, contributors],
  );

  const valueOf = useCallback(
    (login: string): ToggleValue => {
      if (login in edits) return edits[login];
      return baseOverrideOf(login) ?? "unset";
    },
    [edits, baseOverrideOf],
  );

  const effectiveOf = useCallback(
    (login: string) => {
      const forkHeuristic = contributors.find((c) => c.login === login)?.forkHeuristic ?? null;
      return resolveEffective(toClassification(valueOf(login)), forkHeuristic);
    },
    [contributors, valueOf],
  );

  const onToggle = useCallback(
    (login: string, value: ToggleValue) => {
      // Local preview only — never fires an API call. If there's no token,
      // prompt for one inline rather than letting a later save fail silently.
      setEdits((prev) => ({ ...prev, [login]: value }));
      if (!hasToken) tokenInputRef.current?.focus();
    },
    [hasToken],
  );

  const dirty = Object.keys(edits).length > 0;

  const onSave = useCallback(async () => {
    if (!hasToken) {
      tokenInputRef.current?.focus();
      return;
    }
    setSaveState({ kind: "saving" });
    try {
      // Best-effort attribution; a failure here must not block the save.
      let updatedBy = "";
      try {
        updatedBy = await getAuthenticatedLogin(token);
      } catch {
        updatedBy = "";
      }

      // Merge edits over the base into a final login -> classification map.
      const logins = new Set<string>([
        ...contributors.map((c) => c.login),
        ...Object.keys(committedOverrides ?? {}),
        ...Object.keys(edits),
      ]);
      const finalMap: Record<string, Classification> = {};
      for (const login of logins) {
        const value = toClassification(valueOf(login));
        if (value !== null) finalMap[login] = value;
      }

      const { commitUrl } = await saveOverrides(DASHBOARD_REPO, token, {
        updatedAt: new Date().toISOString(),
        updatedBy,
        contributors: finalMap,
      });

      setCommittedOverrides(finalMap);
      setEdits({});
      setSaveState({ kind: "success", commitUrl });
    } catch (err) {
      setSaveState({
        kind: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, [hasToken, token, contributors, committedOverrides, edits, valueOf]);

  return (
    <section aria-label="Admin view" className="admin">
      <h1>Admin</h1>
      <p className="section-lede">
        Classify contributors as internal or external. Manual settings override
        the fork heuristic everywhere.
      </p>

      <TokenField inputRef={tokenInputRef} />

      <div className="admin__actions">
        <button type="button" className="btn" onClick={onSave} disabled={!dirty || saveState.kind === "saving"}>
          {saveState.kind === "saving" ? "Saving…" : "Save classifications"}
        </button>
        {dirty && <span className="admin__dirty">Unsaved changes ({Object.keys(edits).length})</span>}
      </div>
      <SaveStatus state={saveState} />

      <ContributorTable
        contributors={contributors}
        valueOf={valueOf}
        effectiveOf={effectiveOf}
        onToggle={onToggle}
      />
    </section>
  );
}
