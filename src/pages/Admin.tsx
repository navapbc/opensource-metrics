// Admin view. Unit 7 sets up the route + in-memory token lifecycle; Unit 10
// builds the contributor table, 3-state toggle, and Contents API write.

import { useResource } from "../hooks/useResource.ts";
import { loadContributors } from "../lib/data.ts";
import { useToken } from "../context/TokenContext.tsx";
import { Loading } from "../components/states/Loading.tsx";
import { EmptyState } from "../components/states/EmptyState.tsx";
import { ErrorState } from "../components/states/ErrorState.tsx";

export function Admin() {
  const resource = useResource(loadContributors);
  const { hasToken } = useToken();

  if (resource.status === "loading") return <Loading label="Loading contributors…" />;
  if (resource.status === "empty") return <EmptyState />;
  if (resource.status === "error") return <ErrorState error={resource.error} />;

  // Unit 10 replaces this with the ContributorTable + TokenField + SaveStatus.
  return (
    <section aria-label="Admin view">
      <h1>Admin</h1>
      <p>
        {resource.data.length} known contributors.{" "}
        {hasToken ? "Token entered." : "No token entered (read-only)."}
      </p>
    </section>
  );
}
