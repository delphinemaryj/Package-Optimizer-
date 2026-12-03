// Pulls every package from the Orange Health aggregated search API and writes
// a compact data/packages.json for the static site. Runs in GitHub Actions.
import { writeFile, mkdir } from "node:fs/promises";

const BASE = process.env.API_BASE || "https://cerebro.orangehealth.in/api/v3/search/aggregated";
// Same call the site makes: query=a returns every package for a city.
const QUERIES = (process.env.QUERIES || "a").split(",").map((q) => q.trim()).filter(Boolean);

// The API has no city list, so try known Orange Health city codes (and common
// spellings) and keep the ones that return packages. First code per name wins.
const CITY_CANDIDATES = [
  ["del", "Delhi NCR"],
  ["blr", "Bengaluru"], ["bng", "Bengaluru"], ["ban", "Bengaluru"],
  ["hyd", "Hyderabad"], ["mum", "Mumbai"], ["bom", "Mumbai"],
  ["pun", "Pune"], ["pune", "Pune"], ["che", "Chennai"], ["chn", "Chennai"], ["maa", "Chennai"],
  ["kol", "Kolkata"], ["ccu", "Kolkata"], ["ahm", "Ahmedabad"], ["amd", "Ahmedabad"],
  ["jai", "Jaipur"], ["lko", "Lucknow"], ["chd", "Chandigarh"],
];
const ONLY = process.env.CITY_CODE ? process.env.CITY_CODE.split(",") : null;

function parseTatHours(s) {
  if (!s) return null;
  const t = String(s).toLowerCase();
  if (/same\s*day/.test(t)) return 12;
  if (/next\s*day/.test(t)) return 24;
  const m = t.match(/(\d+(?:\.\d+)?)\s*(min|minute|hr|hour|h\b|day|d\b|week)/);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2];
  return u.startsWith("min") ? n / 60 : u.startsWith("d") ? n * 24 : u.startsWith("w") ? n * 168 : n;
}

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
    tat: t.labTatString || t.appTatInformation?.tat_string || null,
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
    tatHours: parseTatHours(p.labTatString || p.appTatInformation?.tat_string),
    samples: Array.isArray(p.collectableSample) ? p.collectableSample : [],
    status: p.status,
    camp: !!p.isCampSpecific,
    tests,
  };
}

async function fetchQuery(city, q) {
  const url = `${BASE}?query=${encodeURIComponent(q)}&city_code=${city}&limit=1000`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      console.warn(`${city} "${q}" attempt ${attempt} failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

async function fetchCity(city) {
  const byId = new Map();
  for (const q of QUERIES) {
    const json = await fetchQuery(city, q);
    if (!json) continue;
    const found = [];
    collectPackages(json, found);
    for (const p of found) {
      const key = String(p.id ?? p.orangePackageId ?? p.packageName);
      if (!byId.has(key)) byId.set(key, p);
    }
  }
  return [...byId.values()]
    .map(slimPackage)
    .filter((p) => p.name && p.tests.length && !p.camp && !(p.status === 0 || p.status === "0" || /inactive/i.test(String(p.status ?? ""))));
}

await mkdir("data", { recursive: true });
const updatedAt = new Date().toISOString();
const cities = [];
const seenNames = new Set();
const seenPrints = new Set();
// If the API ignores an unknown city code and returns another city's list,
// the fingerprint matches one we already have, so skip it.
const fingerprint = (ps) => ps.map((p) => `${p.id}:${p.price}`).sort().join("|");
const candidates = ONLY ? ONLY.map((c) => [c, CITY_CANDIDATES.find(([k]) => k === c)?.[1] || c.toUpperCase()]) : CITY_CANDIDATES;
for (const [code, name] of candidates) {
  if (seenNames.has(name)) continue;
  const packages = await fetchCity(code);
  console.log(`city ${code} (${name}): ${packages.length} packages`);
  if (!packages.length) continue;
  const fp = fingerprint(packages);
  if (seenPrints.has(fp)) { console.log(`  skipping ${code}: same list as a city already added`); continue; }
  seenPrints.add(fp);
  seenNames.add(name);
  cities.push({ code, name, count: packages.length });
  await writeFile(`data/packages-${code}.json`, JSON.stringify({ city: code, cityName: name, updatedAt, packages }));
}

if (!cities.length) {
  console.error("No packages fetched for any city; refusing to publish empty data.");
  process.exit(1);
}
await writeFile("data/cities.json", JSON.stringify({ updatedAt, cities }));
console.log(`Wrote ${cities.length} cities: ${cities.map((c) => c.code).join(", ")}`);
