// The single read seam for committed data. The app fetches static JSON that
// the pipeline commits under public/data/ (served by Pages under BASE_URL).
// Keeping this thin means a future backend swap touches only this file — but
// v1 has no backend; that is a note, not a requirement (TECH_SPEC §16).

import type { Contributor, Current, Overrides, Timeseries } from "../types.ts";

/** Base-aware data directory, e.g. "/opensource-metrics/data/". */
export const DATA_BASE = import.meta.env.BASE_URL + "data/";

/** Thrown when a data file does not exist yet (pipeline never ran) -> empty UX. */
export class DataNotFoundError extends Error {
  constructor(fileName: string) {
    super(`Data file not found: ${fileName}`);
    this.name = "DataNotFoundError";
  }
}

export async function fetchData<T>(
  fileName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchImpl(DATA_BASE + fileName, { cache: "no-cache" });
  if (res.status === 404) throw new DataNotFoundError(fileName);
  if (!res.ok) {
    throw new Error(`Failed to load ${fileName} (HTTP ${res.status})`);
  }
  return (await res.json()) as T;
}

export const loadCurrent = () => fetchData<Current>("current.json");
export const loadContributors = () =>
  fetchData<Contributor[]>("contributors.json");
export const loadTimeseries = () => fetchData<Timeseries>("timeseries.json");

// overrides.json lives at the repo root, not under public/data/, so it is not
// part of the Pages build. The Admin panel reads it directly from GitHub via
// the Contents API (Unit 10); the pipeline reads the committed copy. There is
// therefore no viewer-side loader for it — this type re-export documents intent.
export type { Overrides };
