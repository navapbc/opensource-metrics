// Deterministic ("canonical") JSON serialization: object keys are sorted
// recursively so that, given identical input, the derived data files are
// byte-identical across runs. Array order is the caller's responsibility
// (metric functions sort their arrays with stable tie-breakers).
//
// This underpins the reproducibility/audit guarantee (plan D2/Unit 5): a
// re-derivation from the committed raw history reproduces the same bytes.

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/** Serialize with recursively sorted keys and a trailing newline. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value), null, 2) + "\n";
}
