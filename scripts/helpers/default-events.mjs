// Reads the default event list from data/marketing.json (used when the database has no saved content).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

export function getDefaultsEvents() {
  return JSON.parse(readFileSync(join(here, "..", "..", "data", "marketing.json"), "utf8")).events;
}
