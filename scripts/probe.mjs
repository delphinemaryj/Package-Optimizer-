// Diagnostic: how many tests each query returns, and the glucose tests.
const BASE = "https://cerebro.orangehealth.in/api/v3/search/aggregated";
const all = new Map();
for (const q of ["a", "e", "i", "o", "u", "glucose", "gtt", "gct", "t", " ", ""]) {
  const res = await fetch(`${BASE}?query=${encodeURIComponent(q)}&city_code=del&limit=1000`);
  const j = await res.json().catch(() => ({}));
  const ts = j.tests || [];
  ts.forEach((t) => all.set(t.id, t));
  console.log(`query="${q}" HTTP ${res.status} tests=${ts.length} tests_count=${j.tests_count} packages=${(j.packages || []).length}`);
}
console.log("union tests:", all.size);
for (const t of all.values()) if (/glucose|gtt|gct|sugar/i.test(t.testName + " " + (t.testAlias || []).join(" ")))
  console.log("  ", t.id, "|", t.testName, "| alias:", JSON.stringify(t.testAlias), "| status:", t.status, "| price:", t.consumerPrice);
