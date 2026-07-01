// The pipeline uses the exact same classification logic as the UI. This is a
// single re-export — there is one implementation (src/lib/classify.ts), no
// mirrored copy to drift (plan D7).
export * from "../src/lib/classify.ts";
