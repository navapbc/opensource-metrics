// The parsed, validated repos config, loaded once from the committed JSON via
// Vite. Shared by the app shell and the reporting view (thresholds).
import reposJson from "../../config/repos.json";
import { parseReposConfig } from "./config.ts";

export const appConfig = parseReposConfig(reposJson);
