// The GitHub Pages project-site base path. Must match the repository name so
// that built asset URLs and the runtime data fetch
// (`import.meta.env.BASE_URL + "data/..."`) resolve under /<repo>/.
//
// Shared between vite.config.ts (build-time `base`) and the app so there is a
// single source of truth for the deploy path.
export const BASE_PATH = "/opensource-metrics/";

// The dashboard's own repository — where overrides.json lives and where the
// Admin panel commits via the GitHub Contents API. This is the Nava-owned
// hosting repo, distinct from the tracked target repo in config/repos.json.
export const DASHBOARD_REPO = {
  owner: "navapbc",
  name: "opensource-metrics",
  branch: "main",
} as const;
