// One-off: shrink the large images in /public to WebP (max 1920 px wide, quality 78).
// - Each file over 150 KB becomes a .webp next to it (same name, new extension). JPEG/PNG originals are moved
//   out of public/ to media-originals/ so they never ship in the build. WebP originals are re-encoded in place.
// - bailamos-logo.jpg becomes a 256 px WebP logo (small enough for the 62 px header slot and retina).
// - Writes media-originals/mapping.json and scripts/image-path-rewrite.sql (D1 text replacements to run by hand).
// Run once: node scripts/optimize-public-images.mjs
import sharp from "sharp";
import { readdir, stat, rename, copyFile, mkdir, writeFile, unlink } from "node:fs/promises";
import { join, relative, dirname, extname, basename } from "node:path";

const ROOT = process.cwd();
const PUBLIC = join(ROOT, "public");
const ORIGINALS = join(ROOT, "media-originals", "public");
const THRESHOLD = 150 * 1024;
const MAX_WIDTH = 1920;
const QUALITY = 78;

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
const mapping = [];
const report = [];

for (const file of await walk(PUBLIC)) {
  const ext = extname(file).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp"].includes(ext)) continue;
  const before = (await stat(file)).size;
  const rel = relative(PUBLIC, file).split("\\").join("/");
  const isLogo = rel === "bailamos-logo.jpg";
  if (!isLogo && before <= THRESHOLD) continue;

  const original = join(ORIGINALS, rel);
  await mkdir(dirname(original), { recursive: true });
  await copyFile(file, original); // keep an untouched copy outside public/

  const meta = await sharp(file).metadata();
  const pipeline = sharp(file, { failOn: "none" }).rotate();
  let output;
  if (isLogo) {
    output = join(dirname(file), "bailamos-logo.webp");
    await pipeline.resize(256, 256, { fit: "cover" }).webp({ quality: 85, effort: 6 }).toFile(output + ".tmp");
  } else {
    const target = ext === ".webp" ? file : join(dirname(file), basename(file, extname(file)) + ".webp");
    await pipeline.resize({ width: Math.min(MAX_WIDTH, meta.width || MAX_WIDTH), withoutEnlargement: true })
      .webp({ quality: QUALITY, effort: 5 }).toFile(target + ".tmp");
    output = target;
  }
  // Replace the original only after the new file is fully written.
  const tmp = (isLogo ? join(dirname(file), "bailamos-logo.webp") : output) + ".tmp";
  await rename(tmp, output);
  if (output !== file) await unlink(file);

  const after = (await stat(output)).size;
  const newRel = relative(PUBLIC, output).split("\\").join("/");
  if (newRel !== rel) mapping.push({ from: "/" + rel, to: "/" + newRel });
  report.push({ file: rel, to: newRel, width: meta.width, height: meta.height, before, after });
  console.log(`${rel} ${kb(before)} -> ${newRel} ${kb(after)}`);
}

await mkdir(join(ROOT, "media-originals"), { recursive: true });
await writeFile(join(ROOT, "media-originals", "mapping.json"), JSON.stringify({ mapping, report }, null, 2));

// D1 rewrite: content JSON in the live database still points at the old file names.
const esc = (s) => s.replaceAll("'", "''");
const tables = [
  ["marketing_content", "content_json"],
  ["menu_content", "content_json"],
  ["seo_content", "content_json"],
  ["operations_config", "config_json"],
];
const lines = [
  "-- Rewrites image paths after scripts/optimize-public-images.mjs renamed files to .webp.",
  "-- Run ONCE, AFTER backing up D1, together with the deploy of this change:",
  "--   npx wrangler d1 execute bailamos-db --remote --file=scripts/image-path-rewrite.sql",
  "-- Verify on the live site that no image is broken before removing the backup.",
];
for (const [table, column] of tables) {
  for (const { from, to } of mapping) {
    lines.push(`UPDATE ${table} SET ${column} = REPLACE(${column}, '${esc(from)}', '${esc(to)}');`);
  }
}
await writeFile(join(ROOT, "scripts", "image-path-rewrite.sql"), lines.join("\n") + "\n");
console.log(`\n${mapping.length} path changes written to media-originals/mapping.json and scripts/image-path-rewrite.sql`);
