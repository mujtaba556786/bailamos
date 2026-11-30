// Small source checks for speed and accessibility fixes. Run: npm run test:static-quality
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("uploaded media are cached for a year (keys are unique per upload)", () => {
  const route = readFileSync("app/api/media/[...key]/route.ts", "utf8");
  assert.match(route, /public, max-age=31536000, immutable/);
  assert.doesNotMatch(route, /max-age=86400/);
});

test("footer text is not too faint on the dark background", () => {
  const footer = readFileSync("components/footer.tsx", "utf8");
  assert.doesNotMatch(footer, /text-white\/(10|20|30|40|50)\b/);
});
