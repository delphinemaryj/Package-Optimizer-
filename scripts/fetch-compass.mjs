// Builds compass/data/tracker.json from the audit tracker Google Sheet.
// Publish each tab to the web as CSV (File > Share > Publish to web > CSV) and save the
// links as repository variables: COMPASS_AGENTS_CSV, COMPASS_AUDITS_CSV, COMPASS_SESSIONS_CSV.
// If they are not set, the committed sample data is kept.
//
// Columns (first row is the header, case doesn't matter):
//   Agents:   Agent ID, Name, Team (IS Chat / IS Call), Stage (NHT / OJT / Live), DOJ (YYYY-MM-DD)
//   Audits:   Agent ID, Month (YYYY-MM), Score, Audits, Fatal
//   Sessions: Date (YYYY-MM-DD), Type (Retraining / Refresher), Topic, Agent IDs (comma separated)
import { writeFile } from "node:fs/promises";

const URLS = { agents: process.env.COMPASS_AGENTS_CSV, audits: process.env.COMPASS_AUDITS_CSV, sessions: process.env.COMPASS_SESSIONS_CSV };
if (!URLS.agents || !URLS.audits || !URLS.sessions) {
  console.log("Compass: sheet links not set, keeping compass/data/tracker.json as it is.");
  process.exit(0);
}

function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
  return rows.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}
const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`HTTP ${r.status} for ${u}`); return parseCSV(await r.text()); };

const [ag, au, se] = await Promise.all([get(URLS.agents), get(URLS.audits), get(URLS.sessions)]);
const out = {
  updated: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10),
  agents: ag.map((r) => ({ id: r["agent id"], name: r.name, team: r.team || "IS Chat", stage: r.stage || "Live", doj: r.doj || "" })).filter((a) => a.id && a.name),
  audits: au.map((r) => ({ agent: r["agent id"], month: r.month, score: Number(r.score), audits: Number(r.audits) || 1, fatal: Number(r.fatal) || 0 })).filter((a) => a.agent && /^\d{4}-\d{2}$/.test(a.month) && !Number.isNaN(a.score)),
  sessions: se.map((r, i) => ({ id: "s" + (i + 1), date: r.date, type: /refresh/i.test(r.type) ? "Refresher" : "Retraining", topic: r.topic, agents: (r["agent ids"] || "").split(",").map((x) => x.trim()).filter(Boolean) })).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date)),
};
await writeFile("compass/data/tracker.json", JSON.stringify(out));
console.log(`Compass: ${out.agents.length} agents, ${out.audits.length} audit rows, ${out.sessions.length} sessions.`);
