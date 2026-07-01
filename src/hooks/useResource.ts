import { useEffect, useState } from "react";
import { DataNotFoundError } from "../lib/data.ts";

/** Async resource state machine: loading -> ok | empty | error. */
export type Resource<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "empty" }
  | { status: "error"; error: Error };

/**
 * Load an async resource on mount. A DataNotFoundError (missing data file)
 * resolves to `empty` (first-run UX), any other rejection to `error`. Guards
 * against setting state after unmount.
 */
export function useResource<T>(loader: () => Promise<T>): Resource<T> {
  const [resource, setResource] = useState<Resource<T>>({ status: "loading" });

  useEffect(() => {
    let active = true;
    setResource({ status: "loading" });
    loader().then(
      (data) => {
        if (active) setResource({ status: "ok", data });
      },
      (err: unknown) => {
        if (!active) return;
        if (err instanceof DataNotFoundError) {
          setResource({ status: "empty" });
        } else {
          setResource({
            status: "error",
            error: err instanceof Error ? err : new Error(String(err)),
          });
        }
      },
    );
    return () => {
      active = false;
    };
    // The loader is expected to be a stable module-level function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return resource;
}
