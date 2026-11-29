// Gallery "KI-generiert" flag: validator defaults, strict boolean, and the D1 migration (0018).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import defaults from "../data/marketing.json" with { type: "json" };
import { validateMarketingContent } from "../lib/marketing-content.ts";

const withGallery = (gallery) => {
  const content = structuredClone(defaults);
  content.demoMedia.gallery = gallery;
  return validateMarketingContent(content);
};
const photo = (de, extra = {}) => ({ label: { de, en: de }, source: "Bailamos", url: "https://www.instagram.com/bailamos_waldcafe/", image: `/media/${de}.webp`, ...extra });

test("gallery image without the flag is a real photo (isAiGenerated false)", () => {
  const [item] = withGallery([photo("Bar")]).demoMedia.gallery;
  assert.equal(item.isAiGenerated, false);
});

test("isAiGenerated true is kept", () => {
  const [item] = withGallery([photo("Visualisierung", { isAiGenerated: true })]).demoMedia.gallery;
  assert.equal(item.isAiGenerated, true);
});

test("only a real boolean true counts; strings and numbers do not show the AI badge", () => {
  const gallery = withGallery([
    photo("a", { isAiGenerated: "true" }),
    photo("b", { isAiGenerated: 1 }),
    photo("c", { isAiGenerated: null }),
  ]).demoMedia.gallery;
  assert.deepEqual(gallery.map((item) => item.isAiGenerated), [false, false, false]);
});

test("all gallery images are kept in admin order (no 3-image cap)", () => {
  const items = Array.from({ length: 11 }, (_, index) => photo(`Bild ${index + 1}`));
  const gallery = withGallery(items).demoMedia.gallery;
  assert.equal(gallery.length, 11);
  assert.deepEqual(gallery.map((item) => item.label.de), items.map((item) => item.label.de));
});

test("migration 0018 marks exactly the three AI visualisations and nothing else", async () => {
  const sql = await readFile(new URL("../drizzle/0018_gallery_ai_flag.sql", import.meta.url), "utf8");
  const labels = ["Bar", "Terrasse", "Dekor", "Speisen", "Tacos", "Cocktail", "Gast", "Tisch",
    "So wird unsere Bar aussehen (Visualisierung)", "Farbenfrohe Lampe mit mexikanischen Motiven", "Unser Außenbereich unter den Bäumen"];
  const content = { events: [], demoMedia: { notice: { de: "n", en: "n" }, videos: [], gallery: labels.map((de, index) => photo(de, { image: `/i/${index}.webp` })) } };
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE marketing_content (id TEXT PRIMARY KEY, content_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)");
  db.prepare("INSERT INTO marketing_content VALUES ('primary', ?, 3, 'now')").run(JSON.stringify(content));
  db.exec(sql);
  const row = db.prepare("SELECT content_json, version FROM marketing_content WHERE id = 'primary'").get();
  const gallery = JSON.parse(row.content_json).demoMedia.gallery;
  assert.equal(row.version, 4);
  assert.deepEqual(gallery.map((item) => item.label.de), labels, "order and titles unchanged");
  assert.deepEqual(gallery.map((item) => item.isAiGenerated === true), labels.map((_, index) => index >= 8));
  // The migrated JSON must still pass the validator used on every save.
  const validated = validateMarketingContent({ ...defaults, demoMedia: JSON.parse(row.content_json).demoMedia });
  assert.equal(validated.demoMedia.gallery.filter((item) => item.isAiGenerated).length, 3);
});
