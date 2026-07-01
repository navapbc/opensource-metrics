import { useMemo, useState } from "react";
import type {
  ClassificationSource,
  Contributor,
  EffectiveClassification,
} from "../types.ts";
import { ClassificationToggle, type ToggleValue } from "./ClassificationToggle.tsx";
import { formatDateShort } from "../lib/format.ts";

const SOURCE_LABEL: Record<ClassificationSource, string> = {
  override: "Set manually",
  "fork-heuristic": "Via fork heuristic",
  unknown: "Not set",
};

interface Resolved {
  effectiveClassification: EffectiveClassification;
  classificationSource: ClassificationSource;
}

type StateFilter = "all" | "internal" | "external" | "needs-review";

export function ContributorTable({
  contributors,
  valueOf,
  effectiveOf,
  onToggle,
}: {
  contributors: Contributor[];
  valueOf: (login: string) => ToggleValue;
  effectiveOf: (login: string) => Resolved;
  onToggle: (login: string, value: ToggleValue) => void;
}) {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contributors.filter((c) => {
      if (q && !c.login.toLowerCase().includes(q)) return false;
      const resolved = effectiveOf(c.login);
      switch (stateFilter) {
        case "internal":
          return resolved.effectiveClassification === "internal";
        case "external":
          return resolved.effectiveClassification === "external";
        case "needs-review":
          // Unclassified or heuristic-only (not yet verified by an override).
          return resolved.classificationSource !== "override";
        default:
          return true;
      }
    });
  }, [contributors, search, stateFilter, effectiveOf]);

  return (
    <section aria-label="Contributors">
      <div className="table-controls">
        <label>
          <span className="visually-hidden">Search by login</span>
          <input
            type="search"
            placeholder="Search login…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          <span className="visually-hidden">Filter by classification</span>
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value as StateFilter)}>
            <option value="all">All</option>
            <option value="internal">Internal</option>
            <option value="external">External</option>
            <option value="needs-review">Needs review (unverified)</option>
          </select>
        </label>
        <span className="table-controls__count">{rows.length} shown</span>
      </div>

      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Contributor</th>
              <th scope="col">PRs</th>
              <th scope="col">Issues</th>
              <th scope="col">First</th>
              <th scope="col">Last</th>
              <th scope="col">Source</th>
              <th scope="col">Classification</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const resolved = effectiveOf(c.login);
              const unverified = resolved.classificationSource !== "override";
              return (
                <tr key={c.login} className={unverified ? "row--unverified" : undefined}>
                  <td className="col-sticky">
                    <span className="leader">
                      {c.avatarUrl && (
                        <img
                          className="leader__avatar"
                          src={c.avatarUrl}
                          alt=""
                          width={20}
                          height={20}
                          loading="lazy"
                        />
                      )}
                      <a
                        href={`https://github.com/${encodeURIComponent(c.login)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {c.login}
                      </a>
                    </span>
                  </td>
                  <td>{c.prCount}</td>
                  <td>{c.issueCount}</td>
                  <td>{formatDateShort(c.firstContributionAt)}</td>
                  <td>{formatDateShort(c.lastContributionAt)}</td>
                  <td>
                    <span className="source-badge">{SOURCE_LABEL[resolved.classificationSource]}</span>
                  </td>
                  <td>
                    <ClassificationToggle
                      label={`Classification for ${c.login}`}
                      value={valueOf(c.login)}
                      onChange={(v) => onToggle(c.login, v)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
