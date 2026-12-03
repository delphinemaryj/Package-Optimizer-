// Pulls every package from the Orange Health aggregated search API and writes
// a compact data/packages.json for the static site. Runs in GitHub Actions.
import { writeFile, mkdir } from "node:fs/promises";

const BASE = process.env.API_BASE || "https://cerebro.orangehealth.in/api/v3/search/aggregated";
// Same call the site makes: query=a returns every package for a city.
const QUERIES = (process.env.QUERIES || "a").split(",").map((q) => q.trim()).filter(Boolean);

// The cities shown in the dropdown, in order. Each lists codes to try; the
// first code that returns packages is used.
const CITIES = [
  { name: "Bangalore", codes: ["blr"] },
  { name: "Mumbai", codes: ["mum"] },
  { name: "Hyderabad", codes: ["hyd"] },
  { name: "Pune", codes: ["pnq", "pun", "pune", "pne", "pn", "poo", "pnc", "pu"] },
  { name: "NCR", codes: ["del"] },
];
const ONLY = process.env.CITY_CODE ? process.env.CITY_CODE.split(",") : null;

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
    alias: (Array.isArray(t.testAlias) ? t.testAlias : []).flatMap((x) => String(x || "").split("|")).map((x) => x.trim()).filter(Boolean),
    price: num(t.consumerPrice),
    mrp: num(t.strikeOffPrice),
    fasting: !!Number(t.isFastingRequired || 0),
    tat: t.labTatString || t.appTatInformation?.tat_string || null,
    labTat: num(t.labTat),
    params: (t.parameters || []).map((p) => (typeof p === "string" ? p : p?.name)).filter(Boolean),
    samples: Array.isArray(t.collectableSample) ? t.collectableSample : [],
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
    labTat: num(p.labTat),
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

const isLive = (x) => !(x.status === 0 || x.status === "0" || /inactive/i.test(String(x.status ?? "")));

async function fetchCity(city) {
  const byId = new Map();
  const testsById = new Map();
  let logisticTat = null;
  for (const q of QUERIES) {
    const json = await fetchQuery(city, q);
    if (!json) continue;
    if (logisticTat == null && json.logisticTat != null) logisticTat = Number(json.logisticTat);
    const found = [];
    collectPackages(json, found);
    for (const p of found) {
      const key = String(p.id ?? p.orangePackageId ?? p.packageName);
      if (!byId.has(key)) byId.set(key, p);
    }
    // Standalone tests (json.tests): every test that can be booked on its own,
    // including ones that are not part of any package.
    for (const t of Array.isArray(json.tests) ? json.tests : []) {
      const key = String(t.id ?? t.orangeTestId ?? t.testName);
      if (t.testName && isLive(t) && !testsById.has(key)) testsById.set(key, t);
    }
  }
  return {
    packages: [...byId.values()].map(slimPackage).filter((p) => p.name && p.tests.length && !p.camp && isLive(p)),
    tests: [...testsById.values()].map(slimTest),
    logisticTat,
  };
}

await mkdir("data", { recursive: true });
const updatedAt = new Date().toISOString();
const cities = [];
const wanted = ONLY ? CITIES.filter((c) => c.codes.some((k) => ONLY.includes(k))) : CITIES;
for (const { name, codes } of wanted) {
  let found = null;
  for (const code of codes) {
    const { packages, tests, logisticTat } = await fetchCity(code);
    console.log(`city ${name} code ${code}: ${packages.length} packages, ${tests.length} tests`);
    if (packages.length) { found = { code, packages, tests, logisticTat }; break; }
  }
  if (!found) { cities.push({ code: codes[0], name, count: 0 }); continue; }
  cities.push({ code: found.code, name, count: found.packages.length });
  await writeFile(`data/packages-${found.code}.json`, JSON.stringify({ city: found.code, cityName: name, updatedAt, logisticTat: found.logisticTat, packages: found.packages, tests: found.tests }));
}

if (!cities.some((c) => c.count)) {
  console.error("No packages fetched for any city; refusing to publish empty data.");
  process.exit(1);
}
await writeFile("data/cities.json", JSON.stringify({ updatedAt, cities }));
console.log(`Cities: ${cities.map((c) => `${c.name}=${c.code}(${c.count})`).join(", ")}`);
