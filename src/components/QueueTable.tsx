import type { QueueItem } from "../types.ts";
import { StaleBadge } from "./StaleBadge.tsx";

/**
 * Open-queue table (PRs or issues), sorted oldest-first by the caller. Titles
 * link out to GitHub (JSX auto-escapes all GitHub-sourced text — no
 * dangerouslySetInnerHTML). Wrapped in a horizontally-scrollable container with
 * a sticky first column for narrow viewports (shared pattern, reused by Unit 10).
 */
export function QueueTable({
  items,
  caption,
  emptyMessage,
}: {
  items: QueueItem[];
  caption: string;
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return (
      <section aria-label={caption}>
        <h2>{caption}</h2>
        <p className="empty-note">{emptyMessage}</p>
      </section>
    );
  }

  return (
    <section aria-label={caption}>
      <h2>{caption}</h2>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Title</th>
              <th scope="col">Author</th>
              <th scope="col">Age</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.number}>
                <td className="col-sticky">{item.number}</td>
                <td>
                  <a href={item.url} target="_blank" rel="noopener noreferrer">
                    {item.title}
                  </a>
                </td>
                <td>{item.author}</td>
                <td>{item.ageDays}d</td>
                <td>{item.isStale ? <StaleBadge /> : <span aria-hidden="true">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
