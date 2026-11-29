// Legal notice uses the current German law reference (§ 5 DDG replaced § 5 TMG in May 2024). Run: npm run test:legal
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pages = ["app/impressum/page.tsx", "app/en/impressum/page.tsx"];

for (const file of pages) {
  test(`${file} cites § 5 DDG and not § 5 TMG`, () => {
    const source = readFileSync(file, "utf8");
    assert.match(source, /§ 5 DDG/);
    assert.doesNotMatch(source, /TMG/);
  });
}
