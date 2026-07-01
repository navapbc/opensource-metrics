import type { RepoRef } from "../types.ts";

/**
 * Renders a static, non-interactive label when only one repo is configured
 * (the v1 case) and an interactive dropdown only at 2+ repos.
 */
export function RepoSelector({
  repos,
  selected,
  onSelect,
}: {
  repos: RepoRef[];
  selected: string; // "owner/name"
  onSelect?: (slug: string) => void;
}) {
  const label = (r: RepoRef) => r.label || `${r.owner}/${r.name}`;
  const slug = (r: RepoRef) => `${r.owner}/${r.name}`;
  const current = repos.find((r) => slug(r) === selected) ?? repos[0];

  if (repos.length <= 1) {
    return (
      <span className="repo-selector repo-selector--static">
        {current ? label(current) : "—"}
      </span>
    );
  }

  return (
    <label className="repo-selector">
      <span className="visually-hidden">Repository</span>
      <select
        value={selected}
        onChange={(e) => onSelect?.(e.target.value)}
        aria-label="Repository"
      >
        {repos.map((r) => (
          <option key={slug(r)} value={slug(r)}>
            {label(r)}
          </option>
        ))}
      </select>
    </label>
  );
}
