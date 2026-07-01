import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import reposJson from "../config/repos.json";
import { parseReposConfig } from "./lib/config.ts";
import { useResource } from "./hooks/useResource.ts";
import { loadCurrent } from "./lib/data.ts";
import { formatDateTimeUTC, shortSha } from "./lib/format.ts";
import { Tabs, type TabDef } from "./components/Tabs.tsx";
import { RepoSelector } from "./components/RepoSelector.tsx";
import { StaleBanner } from "./components/StaleBanner.tsx";
import { TokenProvider } from "./context/TokenContext.tsx";
import { Operational, Reporting } from "./pages/Dashboard.tsx";
import { Admin } from "./pages/Admin.tsx";
import type { Resource } from "./hooks/useResource.ts";
import type { Current } from "./types.ts";
import "./app.css";

// Config is committed + validated (Unit 2 tests); parse once at module load.
const config = parseReposConfig(reposJson);

const TABS: TabDef[] = [
  { to: "/", label: "Operational" },
  { to: "/reporting", label: "Reporting" },
  { to: "/admin", label: "Admin" },
];

function DataFreshness({ resource }: { resource: Resource<Current> }) {
  if (resource.status !== "ok") return null;
  const { generatedAt, commitSha } = resource.data;
  return (
    <div className="freshness">
      <span>Data as of {formatDateTimeUTC(generatedAt)}</span>
      <span className="freshness__sha" title={commitSha ?? undefined}>
        snapshot {shortSha(commitSha)}
      </span>
    </div>
  );
}

function Layout() {
  const currentRes = useResource(loadCurrent);
  const now = Date.now();

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="app-header__top">
          <h1 className="app-header__brand">Open Source Contributor Dashboard</h1>
          <RepoSelector repos={config.repos} selected={config.defaultRepo} />
        </div>
        <DataFreshness resource={currentRes} />
        <Tabs tabs={TABS} />
      </header>

      {currentRes.status === "ok" && (
        <StaleBanner generatedAt={currentRes.data.generatedAt} now={now} />
      )}

      <main id="main" className="app-main" role="tabpanel" aria-label="View content">
        <Routes>
          <Route path="/" element={<Operational resource={currentRes} />} />
          <Route path="/reporting" element={<Reporting />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

export function App() {
  return (
    <TokenProvider>
      <HashRouter>
        <Layout />
      </HashRouter>
    </TokenProvider>
  );
}
