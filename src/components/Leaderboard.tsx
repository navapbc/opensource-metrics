import type { Leader } from "../types.ts";

/** Top external contributors over the project's life, ranked by merged PRs. */
export function Leaderboard({ leaders }: { leaders: Leader[] }) {
  if (leaders.length === 0) {
    return (
      <section aria-label="Top external contributors">
        <h2>Top external contributors</h2>
        <p className="empty-note">No external contributors yet.</p>
      </section>
    );
  }

  return (
    <section aria-label="Top external contributors">
      <h2>Top external contributors</h2>
      <p className="section-lede">Code contributors (PR-based), ranked by merged PRs.</p>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Contributor</th>
              <th scope="col">Merged PRs</th>
              <th scope="col">External PRs</th>
            </tr>
          </thead>
          <tbody>
            {leaders.map((leader, i) => (
              <tr key={leader.login}>
                <td className="col-sticky">{i + 1}</td>
                <td>
                  <span className="leader">
                    {leader.avatarUrl && (
                      <img
                        className="leader__avatar"
                        src={leader.avatarUrl}
                        alt=""
                        width={20}
                        height={20}
                        loading="lazy"
                      />
                    )}
                    <a
                      href={`https://github.com/${encodeURIComponent(leader.login)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {leader.login}
                    </a>
                  </span>
                </td>
                <td>{leader.mergedPrCount}</td>
                <td>{leader.prCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
