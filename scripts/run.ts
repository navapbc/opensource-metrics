// Pipeline entry point for `npm run fetch`.
//
// Unit 1 scaffold: this is a stub so the script referenced by the workflow
// exists. Unit 4 (fetch) and Unit 5 (compute) replace the body with the real
// fetch -> compute -> write pipeline (and honor the --reclassify-only flag
// used by the overrides.json push trigger, see plan D1).
const reclassifyOnly = process.argv.includes("--reclassify-only");

async function main() {
  console.log(
    `[run] pipeline stub — reclassifyOnly=${reclassifyOnly}. ` +
      `Real implementation lands in Units 4-5.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
