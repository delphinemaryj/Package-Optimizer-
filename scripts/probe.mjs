// Diagnostic: prints the shape of the API response so new fields are easy to spot.
const BASE = "https://cerebro.orangehealth.in/api/v3/search/aggregated";
for (const q of ["a", "procalcitonin"]) {
  const res = await fetch(`${BASE}?query=${encodeURIComponent(q)}&city_code=del&limit=1000`);
  const text = await res.text();
  console.log(`--- query=${q} HTTP ${res.status} ${text.length} chars, mentions procalcitonin: ${/procalcitonin/i.test(text)}`);
  let j; try { j = JSON.parse(text); } catch { console.log(text.slice(0, 300)); continue; }
  const walk = (o, path, depth) => {
    if (depth > 2 || !o || typeof o !== "object") return;
    if (Array.isArray(o)) {
      console.log(`${path}: array(${o.length})`);
      if (o[0] && typeof o[0] === "object") console.log(`${path}[0] keys: ${Object.keys(o[0]).join(",")}`);
      return;
    }
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === "object") walk(v, `${path}.${k}`, depth + 1);
      else console.log(`${path}.${k} = ${JSON.stringify(v)}`);
    }
  };
  walk(j, "$", 0);
  const m = text.match(/.{0,200}procalcitonin.{0,300}/i);
  if (m) console.log("context:", m[0]);
}
