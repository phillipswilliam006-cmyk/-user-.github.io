#!/usr/bin/env node
// Turns the US Census ZIP Code Tabulation Area gazetteer (public domain) into small lookup
// files the site loads on demand: site/data/zips/208.json = {"20852":[39.05,-77.12], ...}
//
//   node scripts/build-zips.mjs path/to/Gaz_zcta_national.txt
// The weekly workflow downloads and unzips that file first.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function parseGazetteer(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split("\t").map((h) => h.trim().toUpperCase());
  const iz = head.indexOf("GEOID"), ilat = head.indexOf("INTPTLAT"), ilng = head.indexOf("INTPTLONG");
  if (iz < 0 || ilat < 0 || ilng < 0) throw new Error("unexpected gazetteer columns: " + head.join(","));
  const groups = {};
  for (const line of lines.slice(1)) {
    const c = line.split("\t");
    const zip = c[iz].trim();
    const lat = Number(c[ilat]), lng = Number(c[ilng]);
    if (!/^\d{5}$/.test(zip) || !isFinite(lat) || !isFinite(lng)) continue;
    (groups[zip.slice(0, 3)] ??= {})[zip] = [Number(lat.toFixed(3)), Number(lng.toFixed(3))];
  }
  return groups;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: build-zips.mjs <gazetteer.txt>");
  const groups = parseGazetteer(await readFile(file, "utf8"));
  const dir = path.join(ROOT, "site/data/zips");
  await mkdir(dir, { recursive: true });
  let n = 0;
  for (const [p, zips] of Object.entries(groups)) { await writeFile(path.join(dir, `${p}.json`), JSON.stringify(zips)); n += Object.keys(zips).length; }
  console.log(`Wrote ${n} ZIP codes in ${Object.keys(groups).length} files`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
