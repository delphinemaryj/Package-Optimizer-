// Pulls every package from the Orange Health aggregated search API and writes
// a compact data/packages.json for the static site. Runs in GitHub Actions.
import { writeFile, mkdir } from "node:fs/promises";

const CITY = process.env.CITY_CODE || "del";
const BASE = process.env.API_BASE || "https://cerebro.orangehealth.in/api/v3/search/aggregated";
// Same call the site makes: query=a returns every package for the city.
// Extra queries can be added (comma separated) via QUERIES env; results merge by id.
const QUERIES = (process.env.QUERIES || "a").split(",").map((q) => q.trim()).filter(Boolean);

function collectPackages(node, out) {
  if (Array.isArray(node)) { for (const n of node) collectPackages(n, out); return; }
  if (node && typeof node === "object") {
    if (Array.isArray(node.testsMetadata) && (node.packageName || node.name)) out.push(node);
    for (const v of Object.values(node)) if (v && typeof v === "object") collectPackages(v, out);
  }
}

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

function slimTest(t) {
  return {
    id: t.id ?? t.orangeTestId ?? t.testName,
    name: t.testName || t.name || "",
    alias: Array.isArray(t.testAlias) ? t.testAlias.filter(Boolean) : [],
    price: num(t.consumerPrice),
    mrp: num(t.strikeOffPrice),
    fasting: !!Number(t.isFastingRequired || 0),
    params: (t.parameters || []).map((p) => (typeof p === "string" ? p : p?.name)).filter(Boolean),
  };
}

function slimPackage(p) {
  const tests = p.testsMetadata.map(slimTest);
  return {
    id: p.id ?? p.orangePackageId,
    name: p.packageName || p.name,
    slug: p.slug || null,
    price: num(p.consumerPrice),
    mrp: num(p.totalTestsPrice),
    params: num(p.numberOfParameters) ?? tests.reduce((s, t) => s + t.params.length, 0),
    fasting: !!Number(p.isFastingRequired || 0),
    gender: p.genderDescription || null,
    tat: p.labTatString || p.appTatInformation?.tat_string || null,
    samples: Array.isArray(p.collectableSample) ? p.collectableSample : [],
    status: p.status,
    camp: !!p.isCampSpecific,
    tests,
  };
}

async function fetchQuery(q) {
  const url = `${BASE}?query=${encodeURIComponent(q)}&city_code=${CITY}&limit=1000`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      console.warn(`query "${q}" attempt ${attempt} failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

const byId = new Map();
let ok = 0;
for (const q of QUERIES) {
  const json = await fetchQuery(q);
  if (!json) continue;
  ok++;
  const found = [];
  collectPackages(json, found);
  for (const p of found) {
    const key = String(p.id ?? p.orangePackageId ?? p.packageName);
    if (!byId.has(key)) byId.set(key, p);
  }
  console.log(`query "${q}": ${found.length} packages, ${byId.size} unique so far`);
}

if (!ok || byId.size === 0) {
  console.error("No packages fetched; refusing to publish empty data.");
  process.exit(1);
}

const packages = [...byId.values()]
  .map(slimPackage)
  .filter((p) => p.name && p.tests.length && !p.camp && !(p.status === 0 || p.status === "0" || /inactive/i.test(String(p.status ?? ""))));

await mkdir("data", { recursive: true });
await writeFile(
  "data/packages.json",
  JSON.stringify({ city: CITY, updatedAt: new Date().toISOString(), packages })
);
console.log(`Wrote ${packages.length} packages to data/packages.json`);
