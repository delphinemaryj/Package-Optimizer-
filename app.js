(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const els = {
    q: $("q"), suggest: $("suggest"), chips: $("chips"), results: $("results"),
    status: $("status"), toolbar: $("toolbar"), count: $("count"), sort: $("sort"),
    summary: $("summary"), picks: $("picks"), updated: $("updated"), city: $("city"),
    cmpBar: $("cmpBar"), tabs: $("tabs"), cmpModal: $("cmpModal"), cmpBody: $("cmpBody"),
  };

  const API = "https://cerebro.orangehealth.in/api/v3/search/aggregated";
  // Always shown in the dropdown. data/cities.json (written by the daily job)
// can correct a code, e.g. once Pune's code is confirmed.
const FALLBACK_CITIES = [
    { code: "blr", name: "Bangalore" },
    { code: "mum", name: "Mumbai" },
    { code: "hyd", name: "Hyderabad" },
    { code: "pnq", name: "Pune" },
    { code: "del", name: "NCR" },
  ];
  const MAX_COMPARE = 4;

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rupee = (n) => (n == null || isNaN(n) || !isFinite(n) ? "–" : "₹" + Math.round(n).toLocaleString("en-IN"));
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  let cities = FALLBACK_CITIES;
  let city = "del";
  let packages = [];
  let tests = new Map();   // key -> { key, name, alias[], params[], price, tat, pkgCount }
  let params = new Map();  // normParam -> { name, testKeys:Set }
  let selected = [];       // [{ type:"test"|"param", key, name }]
  let compare = [];        // package ids (strings)
  let activeIdx = -1;
  let currentSuggestions = [];
  let pendingHash = location.hash.slice(1);
  let loadToken = 0;
  let view = "pkg";        // "pkg" | "test"
  let testLimit = 60;

  // ---------- TAT ----------
  const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  function tatHours(s) {
    if (!s) return null;
    const t = String(s).toLowerCase();
    // Report date such as "Fri, 11 Dec": hours from now until the end of that day.
    const d = t.match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
    if (d) {
      const now = new Date();
      let when = new Date(now.getFullYear(), MONTHS.indexOf(d[2]), Number(d[1]), 23, 59);
      if (when < now - 864e5 * 30) when = new Date(now.getFullYear() + 1, MONTHS.indexOf(d[2]), Number(d[1]), 23, 59);
      return Math.max(0, (when - now) / 36e5);
    }
    if (/same\s*day/.test(t)) return 12;
    if (/next\s*day/.test(t)) return 24;
    const m = t.match(/(\d+(?:\.\d+)?)\s*(min|minute|hr|hour|h\b|day|d\b|week)/);
    if (!m) return null;
    const n = Number(m[1]), u = m[2];
    return u.startsWith("min") ? n / 60 : u.startsWith("d") ? n * 24 : u.startsWith("w") ? n * 168 : n;
  }
  const tatOf = (p) => tatHours(p.tat) ?? p.labTat ?? null;
  const tatLabel = (p) => p.tat || "Not listed";
  // "in 6 hours" or "by Fri, 11 Dec"
  const tatText = (p) => (!p.tat ? "time not listed" : /\d{1,2}\s*[a-z]{3}/i.test(p.tat) && !/hour|hr|min|day|week/i.test(p.tat) ? "by " + p.tat : "in " + p.tat);

  // ---------- data shaping (live API response -> compact form) ----------
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  function collect(node, out) {
    if (Array.isArray(node)) { node.forEach((n) => collect(n, out)); return; }
    if (node && typeof node === "object") {
      if (Array.isArray(node.testsMetadata) && (node.packageName || node.name)) out.push(node);
      for (const v of Object.values(node)) if (v && typeof v === "object") collect(v, out);
    }
  }
  const slimTest = (x) => ({
    id: x.id ?? x.orangeTestId ?? x.testName, name: x.testName || x.name || "",
    alias: splitAlias(x.testAlias),
    price: num(x.consumerPrice), mrp: num(x.strikeOffPrice), fasting: !!Number(x.isFastingRequired || 0),
    tat: x.labTatString || x.appTatInformation?.tat_string || null, labTat: num(x.labTat),
    params: (x.parameters || []).map((y) => (typeof y === "string" ? y : y?.name)).filter(Boolean),
  });
  function liveTests(json) {
    const seen = new Set();
    return (Array.isArray(json?.tests) ? json.tests : []).filter((x) => {
      const k = String(x.id ?? x.orangeTestId ?? x.testName);
      if (!x.testName || seen.has(k) || x.status === 0 || /inactive/i.test(String(x.status ?? ""))) return false;
      seen.add(k); return true;
    }).map(slimTest);
  }
  function slimLive(json) {
    const raw = [];
    collect(json, raw);
    const seen = new Set();
    return raw.filter((p) => {
      const k = String(p.id ?? p.orangePackageId ?? p.packageName);
      if (seen.has(k) || p.isCampSpecific || p.status === 0 || /inactive/i.test(String(p.status ?? ""))) return false;
      seen.add(k); return true;
    }).map((p) => {
      const t = p.testsMetadata.map((x) => ({
        id: x.id ?? x.orangeTestId ?? x.testName, name: x.testName || x.name || "",
        alias: splitAlias(x.testAlias),
        price: num(x.consumerPrice), mrp: num(x.strikeOffPrice), fasting: !!Number(x.isFastingRequired || 0),
        tat: x.labTatString || x.appTatInformation?.tat_string || null, labTat: num(x.labTat),
        params: (x.parameters || []).map((y) => (typeof y === "string" ? y : y?.name)).filter(Boolean),
      }));
      const tat = p.labTatString || p.appTatInformation?.tat_string || null;
      return {
        id: p.id ?? p.orangePackageId, name: p.packageName || p.name, price: num(p.consumerPrice), mrp: num(p.totalTestsPrice),
        params: num(p.numberOfParameters) ?? t.reduce((s, x) => s + x.params.length, 0),
        fasting: !!Number(p.isFastingRequired || 0), gender: p.genderDescription || null,
        tat, labTat: num(p.labTat),
        samples: Array.isArray(p.collectableSample) ? p.collectableSample : [], tests: t,
      };
    });
  }

  // Common short names the catalogue doesn't spell out. Each maps to words
  // that appear in the real test names.
  const SYNONYMS = {
    gtt: ["glucose challenge", "glucose tolerance"], ogtt: ["glucose challenge", "glucose tolerance"],
    "glucose tolerance": ["glucose challenge"], gct: ["glucose challenge"], ogct: ["glucose challenge"],
    sugar: ["glucose", "sugar"], "blood sugar": ["glucose", "blood sugar"], cbc: ["complete blood count", "haemogram", "hemogram"],
    kft: ["kidney function", "renal function"], rft: ["renal function", "kidney function"], lft: ["liver function"],
    tft: ["thyroid"], vit: ["vitamin"], "vit d": ["vitamin d"], "vit b12": ["vitamin b12"], b12: ["vitamin b12"],
    pct: ["procalcitonin"], crp: ["c reactive protein", "crp"], esr: ["erythrocyte sedimentation", "esr"],
    hba1c: ["hba1c", "glycosylated"], psa: ["prostate specific antigen", "psa"], ua: ["uric acid"],
  };
  const splitAlias = (a) => (Array.isArray(a) ? a : [])
    .flatMap((x) => String(x || "").split("|")).map((x) => x.trim()).filter(Boolean);
  const testKey = (t) => (t.id != null && t.id !== "" ? "id:" + t.id : "n:" + norm(t.name));

  function buildIndex(standalone) {
    tests = new Map();
    params = new Map();
    // Standalone catalogue first: its price is the real "book it alone" price.
    for (const t of standalone || []) {
      const key = testKey(t);
      if (tests.has(key)) continue;
      tests.set(key, { key, name: t.name, alias: t.alias || [], params: t.params || [], price: t.price, mrp: t.mrp, fasting: t.fasting, tat: t.tat, labTat: t.labTat, pkgCount: 0, standalone: true });
      for (const pr of t.params || []) {
        const n = norm(pr);
        if (!n) continue;
        let pe = params.get(n);
        if (!pe) params.set(n, (pe = { name: pr, testKeys: new Set() }));
        pe.testKeys.add(key);
      }
    }
    for (const p of packages) {
      p.testKeys = new Set();
      p.paramSet = new Set();
      for (const t of p.tests) {
        const key = testKey(t);
        t.key = key;
        p.testKeys.add(key);
        let entry = tests.get(key);
        if (!entry) {
          entry = { key, name: t.name, alias: t.alias || [], params: t.params || [], price: t.price, mrp: t.mrp, fasting: t.fasting, tat: t.tat, labTat: t.labTat, pkgCount: 0 };
          tests.set(key, entry);
        }
        entry.pkgCount++;
        if (!entry.standalone && t.price != null && (entry.price == null || t.price < entry.price)) entry.price = t.price;
        for (const pr of t.params || []) {
          const n = norm(pr);
          if (!n) continue;
          p.paramSet.add(n);
          let pe = params.get(n);
          if (!pe) params.set(n, (pe = { name: pr, testKeys: new Set() }));
          pe.testKeys.add(key);
        }
      }
    }
  }

  // ---------- coverage ----------
  function covers(p, sel) {
    if (sel.type === "param") return p.paramSet.has(sel.key);
    if (p.testKeys.has(sel.key)) return true;
    // A package also covers a test if it contains every parameter of that test
    // (e.g. TSH alone is covered by a Thyroid Profile).
    const t = tests.get(sel.key);
    if (!t || !t.params.length) return false;
    return t.params.every((pr) => p.paramSet.has(norm(pr)));
  }
  const coversAll = (p) => selected.every((s) => covers(p, s));

  function individualCost(sel) {
    if (sel.type === "test") return tests.get(sel.key)?.price ?? null;
    let best = null;
    for (const k of params.get(sel.key)?.testKeys || []) {
      const pr = tests.get(k)?.price;
      if (pr != null && (best == null || pr < best)) best = pr;
    }
    return best;
  }
  const discount = (p) => (p.mrp && p.price && p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0);
  const perParam = (p) => (p.price && p.params ? p.price / p.params : Infinity);

  // ---------- search suggestions ----------
  function score(text, q, words) {
    const n = norm(text);
    if (!n) return 0;
    if (n === q) return 100;
    if (n.startsWith(q)) return 80;
    if (n.split(" ").some((w) => w.startsWith(q))) return 60;
    if (words.every((w) => n.includes(w))) return 40;
    if (q.length >= 3 && n.replace(/ /g, "").includes(q.replace(/ /g, ""))) return 30;
    return 0;
  }

  function suggestions(raw) {
    const q = norm(raw);
    if (!q) return [];
    const words = q.split(" ");
    const chosen = new Set(selected.map((s) => s.type + s.key));
    const out = [];
    for (const t of tests.values()) {
      const syn = (SYNONYMS[q] || []).map((x) => (norm(t.name).includes(x) || t.alias.some((a) => norm(a).includes(x)) ? 55 : 0));
      const s = Math.max(score(t.name, q, words), ...t.alias.map((a) => score(a, q, words) - 5), ...syn);
      if (s > 0 && !chosen.has("test" + t.key)) out.push({ type: "test", key: t.key, name: t.name, s: s + Math.min(t.pkgCount, 10) / 10, meta: t.pkgCount ? `in ${plural(t.pkgCount, "package")}` : `individual · ${rupee(t.price)}` });
    }
    for (const [k, pe] of params) {
      const s = score(pe.name, q, words);
      if (s > 0 && !chosen.has("param" + k) && !out.some((o) => norm(o.name) === k)) {
        out.push({ type: "param", key: k, name: pe.name, s: s - 10, meta: `in ${plural(pe.testKeys.size, "test")}` });
      }
    }
    return out.sort((a, b) => b.s - a.s || a.name.localeCompare(b.name)).slice(0, 20);
  }

  function highlight(name, raw) {
    const q = raw.trim();
    const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return esc(name);
    return esc(name.slice(0, i)) + "<mark>" + esc(name.slice(i, i + q.length)) + "</mark>" + esc(name.slice(i + q.length));
  }

  function renderSuggest() {
    const raw = els.q.value;
    currentSuggestions = suggestions(raw);
    activeIdx = currentSuggestions.length ? 0 : -1;
    if (!raw.trim()) { els.suggest.hidden = true; return; }
    els.suggest.innerHTML = currentSuggestions.length
      ? currentSuggestions.map((s, i) => `<li role="option" data-i="${i}" aria-selected="${i === activeIdx}"><span><span class="s-kind">${s.type === "param" ? "Parameter" : "Test"}</span><span class="s-name">${highlight(s.name, raw)}</span></span><span class="s-meta">${esc(s.meta)}</span></li>`).join("")
      : `<li class="empty">No test or parameter matches “${esc(raw)}”</li>`;
    els.suggest.hidden = false;
  }

  function moveActive(d) {
    if (!currentSuggestions.length) return;
    activeIdx = (activeIdx + d + currentSuggestions.length) % currentSuggestions.length;
    [...els.suggest.children].forEach((li, i) => li.setAttribute("aria-selected", i === activeIdx));
    els.suggest.children[activeIdx]?.scrollIntoView({ block: "nearest" });
  }

  function pick(i) {
    const s = currentSuggestions[i];
    if (!s) return;
    selected.push({ type: s.type, key: s.key, name: s.name });
    els.q.value = "";
    els.suggest.hidden = true;
    render();
    els.q.focus();
  }

  // ---------- package suggestions ----------
  function suggestionPicks(pool) {
    const picks = [];
    const add = (label, why, p) => {
      if (!p) return;
      const have = picks.find((x) => x.p.id === p.id);
      if (have) { have.label += " · " + label; have.why += " " + why; } else picks.push({ label, why, p });
    };
    const byPrice = [...pool].sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12));
    const byValue = [...pool].sort((a, b) => perParam(a) - perParam(b));
    const byTat = pool.filter((p) => tatOf(p) != null).sort((a, b) => tatOf(a) - tatOf(b) || (a.price ?? 1e12) - (b.price ?? 1e12));
    const byParams = [...pool].sort((a, b) => (b.params || 0) - (a.params || 0) || (a.price ?? 1e12) - (b.price ?? 1e12));

    const cheapest = byPrice[0];
    add("Lowest price", selected.length ? "Cheapest package that covers everything you picked." : "The most affordable package.", cheapest);
    if (byValue[0] && perParam(byValue[0]) !== Infinity) add("Best value", `Only ${rupee(perParam(byValue[0]))} per parameter.`, byValue[0]);
    if (byTat[0]) add("Fastest report", `Report ${tatText(byTat[0])}.`, byTat[0]);
    // Upgrade: the package with the most parameters for at most 50% more than the cheapest.
    if (cheapest?.price) {
      const up = byParams.find((p) => p.id !== cheapest.id && p.price <= cheapest.price * 1.5 && (p.params || 0) > (cheapest.params || 0));
      if (up) add("Worth the upgrade", `${up.params - cheapest.params} more parameters for ${rupee(up.price - cheapest.price)} more than the cheapest.`, up);
    }
    if (byParams[0]) add("Most comprehensive", `${byParams[0].params} parameters across ${plural(byParams[0].tests.length, "test")}.`, byParams[0]);
    return picks.slice(0, 4);
  }

  function renderPicks(list) {
    const pool = selected.length ? list.filter((x) => x.covered === selected.length).map((x) => x.p) : packages;
    const picks = pool.length ? suggestionPicks(pool) : [];
    if (!picks.length) { els.picks.hidden = true; return; }
    els.picks.innerHTML = `<h2>${selected.length ? "Suggested packages for your tests" : "Suggested packages"}</h2>
      <div class="pick-grid">${picks.map(({ label, why, p }) => `
        <button class="pick" data-jump="${esc(p.id)}">
          <span class="pick-label">${esc(label)}</span>
          <span class="pick-name">${esc(p.name)}</span>
          <span class="pick-price">${rupee(p.price)} <span class="pick-tat">· report ${esc(tatText(p))}</span></span>
          <span class="pick-why">${esc(why)}</span>
        </button>`).join("")}</div>`;
    els.picks.hidden = false;
  }

  // ---------- rendering ----------
  function renderChips() {
    els.chips.innerHTML = selected.map((s, i) =>
      `<span class="chip ${s.type === "param" ? "param" : ""}">${esc(s.name)}<button class="x" data-rm="${i}" aria-label="Remove ${esc(s.name)}">×</button></span>`
    ).join("") + (selected.length > 1 ? `<button class="clear" data-clear>Clear all</button>` : "");
  }

  function addOnNote(p, hits) {
    const missing = hits.filter((h) => !h.ok).map((h) => individualCost(h.s));
    if (!missing.length || missing.some((v) => v == null)) return "";
    const add = missing.reduce((a, b) => a + b, 0);
    return `<span class="addon">+ ${rupee(add)} for the missing test${missing.length === 1 ? "" : "s"} = <b>${rupee((p.price ?? 0) + add)}</b> total</span>`;
  }

  // Card for a test booked on its own.
  function singleHtml(sel) {
    const t = tests.get(sel.key);
    if (!t) return "";
    const off = t.mrp && t.price && t.mrp > t.price ? Math.round((1 - t.price / t.mrp) * 100) : 0;
    return `<article class="card single">
      <div class="card-head">
        <div>
          <div class="badges"><span class="badge single">Individual test</span>${t.pkgCount ? `<span class="badge">In ${plural(t.pkgCount, "package")}</span>` : `<span class="badge partial">Not in any package</span>`}</div>
          <h3>${esc(t.name)}</h3>
          <div class="tat"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Report <b>${esc(tatText(t))}</b></div>
          <div class="facts"><span>${plural(t.params.length, "parameter")}</span>${t.fasting ? "<span>Fasting required</span>" : "<span>No fasting</span>"}${t.alias?.length ? `<span>Also called ${esc(t.alias.join(", ").replace(/\|/g, ", ").replace(/,\s*,/g, ",").replace(/,\s*$/, ""))}</span>` : ""}</div>
        </div>
        <div class="price">
          <div class="now">${rupee(t.price)}</div>
          ${off ? `<div><span class="mrp">${rupee(t.mrp)}</span><span class="off">${off}% off</span></div>` : ""}
        </div>
      </div>
      ${t.params.length ? `<div class="detail single-params"><ul class="params">${t.params.map((pr) => `<li>${esc(pr)}</li>`).join("")}</ul></div>` : ""}
    </article>`;
  }

  function cardHtml(p, ctx) {
    const off = discount(p);
    const hits = selected.map((s) => ({ s, ok: covers(p, s) }));
    const covered = hits.filter((h) => h.ok).length;
    const full = selected.length && covered === selected.length;
    const hitTestKeys = new Set(selected.filter((s) => s.type === "test").map((s) => s.key));
    const hitParams = new Set();
    for (const s of selected) {
      if (s.type === "param") hitParams.add(s.key);
      else if (!p.testKeys.has(s.key)) for (const pr of tests.get(s.key)?.params || []) hitParams.add(norm(pr));
    }
    const badges = [];
    if (ctx.bestId === p.id) badges.push(`<span class="badge best">Best price for your tests</span>`);
    if (ctx.fastestId === p.id) badges.push(`<span class="badge fast">Fastest report</span>`);
    if (selected.length > 1) badges.push(full ? `<span class="badge cover">Covers all ${selected.length}</span>` : `<span class="badge partial">Covers ${covered} of ${selected.length}</span>`);
    if (p.gender && !/both|all/i.test(p.gender)) badges.push(`<span class="badge">${esc(p.gender)}</span>`);

    const facts = [
      plural(p.tests.length, "test"),
      p.params ? plural(p.params, "parameter") : "",
      p.fasting ? "Fasting required" : "No fasting",
      p.samples?.length ? esc(p.samples.join(", ")) : "",
    ].filter(Boolean).map((f) => `<span>${f}</span>`).join("");

    const testsHtml = p.tests.map((t) => {
      const isHit = hitTestKeys.has(t.key);
      const meta = [plural(t.params.length, "param"), t.tat ? `report ${esc(tatText(t))}` : "", t.price ? rupee(t.price) + " alone" : ""].filter(Boolean).join(" · ");
      return `<div class="test ${isHit ? "hit" : ""}"><div class="test-head"><span class="tn">${esc(t.name)}</span><span class="tp">${meta}</span></div>${t.params.length ? `<ul class="params">${t.params.map((pr) => `<li class="${isHit || hitParams.has(norm(pr)) ? "hit" : ""}">${esc(pr)}</li>`).join("")}</ul>` : ""}</div>`;
    }).join("");

    const inCmp = compare.includes(String(p.id));
    return `<article class="card ${ctx.bestId === p.id ? "best" : ""}" id="pkg-${esc(p.id)}">
      <div class="card-head">
        <div>
          ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
          <h3>${esc(p.name)}</h3>
          <div class="tat"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Report <b>${esc(tatText(p))}</b></div>
          <div class="facts">${facts}</div>
        </div>
        <div class="price">
          <div class="now">${rupee(p.price)}</div>
          ${off ? `<div><span class="mrp">${rupee(p.mrp)}</span><span class="off">${off}% off</span></div>` : ""}
          <label class="cmp-check"><input type="checkbox" data-cmp="${esc(p.id)}" ${inCmp ? "checked" : ""}> Compare</label>
        </div>
      </div>
      ${selected.length ? `<div class="matched">${hits.map((h) => `<span class="mt ${h.ok ? "" : "miss"}">${h.ok ? "✓" : "✕"} ${esc(h.s.name)}</span>`).join("")}${addOnNote(p, hits)}</div>` : ""}
      <button class="toggle" data-toggle aria-expanded="false">View tests and parameters</button>
      <div class="detail">${testsHtml}</div>
    </article>`;
  }

  function render() {
    renderChips();
    const ctx = {};
    const list = selected.length
      ? packages.map((p) => ({ p, covered: selected.filter((s) => covers(p, s)).length })).filter((x) => x.covered > 0)
      : packages.map((p) => ({ p, covered: 0 }));

    els.summary.hidden = true;
    if (selected.length) {
      const fullMatches = list.filter((x) => x.covered === selected.length).map((x) => x.p);
      const indiv = selected.map(individualCost);
      const indivTotal = indiv.every((v) => v != null) ? indiv.reduce((a, b) => a + b, 0) : null;
      const best = [...fullMatches].sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12))[0];
      const fastest = fullMatches.filter((p) => tatOf(p) != null).sort((a, b) => tatOf(a) - tatOf(b))[0];
      if (fastest && best && tatOf(fastest) < (tatOf(best) ?? Infinity)) ctx.fastestId = fastest.id;
      const many = selected.length > 1;
      let html = "";
      if (best) {
        ctx.bestId = best.id;
        const extra = best.tests.length - selected.length;
        if (indivTotal != null && indivTotal < best.price) {
          html = `<h2>Booking ${many ? "these tests" : "this test"} on ${many ? "their" : "its"} own is cheaper: ${rupee(indivTotal)}</h2><p>The cheapest package with ${many ? "all of them" : "it"} is <b>${esc(best.name)}</b> at <b>${rupee(best.price)}</b> (report ${esc(tatText(best))}), which adds ${extra > 0 ? plural(extra, "more test") : "more parameters"} for ${rupee(best.price - indivTotal)} extra.</p>`;
        } else {
          html = `<h2>Best option: ${esc(best.name)} at ${rupee(best.price)}</h2><p>${indivTotal != null ? `Booking ${many ? "these tests" : "this test"} on ${many ? "their" : "its"} own costs <b>${rupee(indivTotal)}</b>. ` : ""}This package covers ${many ? "all of them" : "it"}${extra > 0 ? ` plus ${plural(extra, "more test")}` : ""}, with ${best.params || "many"} parameters and the report ${esc(tatText(best))}.</p>`;
        }
      } else if (list.length) {
        // Cheapest mix: one package plus the tests it is missing, booked individually.
        const combos = list.map((x) => {
          const missing = selected.filter((s) => !covers(x.p, s));
          const add = missing.map(individualCost);
          return { p: x.p, missing, total: add.every((v) => v != null) ? (x.p.price ?? 0) + add.reduce((a, b) => a + b, 0) : null };
        }).filter((c) => c.total != null).sort((a, b) => a.total - b.total);
        const c = combos[0];
        if (c && (indivTotal == null || c.total < indivTotal)) {
          ctx.bestId = c.p.id;
          html = `<h2>Best combination: ${rupee(c.total)}</h2><p>No single package covers all ${selected.length}. Book <b>${esc(c.p.name)}</b> (${rupee(c.p.price)}) and add <b>${c.missing.map((m) => esc(m.name)).join(", ")}</b> as individual test${c.missing.length === 1 ? "" : "s"}.${indivTotal != null ? ` Booking everything individually costs ${rupee(indivTotal)}.` : ""}</p>`;
        } else {
          html = `<h2>No single package covers all ${selected.length} selections</h2><p>${indivTotal != null ? `Booking them as individual tests is cheapest at <b>${rupee(indivTotal)}</b>. ` : ""}The packages below cover some of them.</p>`;
        }
      } else {
        const names = selected.map((s) => esc(s.name)).join(", ");
        html = `<h2>No package includes ${names}</h2><p>${indivTotal != null ? `Book ${selected.length > 1 ? "them as individual tests" : "it as an individual test"} for <b>${rupee(indivTotal)}</b>. See the details below.` : "Try another test."}</p>`;
      }
      if (html) { els.summary.innerHTML = html; els.summary.hidden = false; }
    }

    renderPicks(list);

    const sort = els.sort.value;
    const price = (x) => x.p.price ?? 1e12;
    const tat = (x) => tatOf(x.p) ?? 1e9;
    list.sort((a, b) => {
      if (sort === "price") return price(a) - price(b);
      if (sort === "tat") return tat(a) - tat(b) || price(a) - price(b);
      if (sort === "params") return (b.p.params || 0) - (a.p.params || 0) || price(a) - price(b);
      if (sort === "value") return perParam(a.p) - perParam(b.p);
      if (sort === "discount") return discount(b.p) - discount(a.p) || price(a) - price(b);
      return b.covered - a.covered || price(a) - price(b);
    });

    els.toolbar.hidden = false;
    const allSingles = [...tests.values()].filter((t) => t.standalone || t.price != null);
    els.tabs.innerHTML = `<button class="tab ${view === "pkg" ? "on" : ""}" data-view="pkg">Packages (${packages.length})</button><button class="tab ${view === "test" ? "on" : ""}" data-view="test">Individual tests (${allSingles.length})</button>`;
    if (view === "test") {
      const chosen = selected.filter((s) => s.type === "test").map((s) => tests.get(s.key)).filter(Boolean);
      const viaParam = selected.filter((s) => s.type === "param").flatMap((s) => [...(params.get(s.key)?.testKeys || [])].map((k) => tests.get(k)));
      let ts = selected.length ? [...new Set([...chosen, ...viaParam])] : allSingles;
      const tp = (t) => t.price ?? 1e12, tt = (t) => tatOf(t) ?? 1e9;
      ts.sort((a, b) => sort === "tat" ? tt(a) - tt(b) || tp(a) - tp(b) : sort === "params" ? b.params.length - a.params.length : sort === "match" ? a.name.localeCompare(b.name) : tp(a) - tp(b));
      els.count.textContent = selected.length ? `${plural(ts.length, "individual test")} for your selection` : `All ${ts.length} individual tests`;
      els.results.innerHTML = ts.slice(0, testLimit).map((t) => singleHtml({ key: t.key })).join("") +
        (ts.length > testLimit ? `<button class="btn more" data-more>Show more (${ts.length - testLimit} left)</button>` : "");
      els.status.textContent = ts.length ? "" : "No individual tests found.";
      renderCompareBar();
      saveHash();
      return;
    }
    els.count.textContent = selected.length
      ? `${plural(list.length, "package")} include${list.length === 1 ? "s" : ""} ${selected.length > 1 ? "your selections" : selected[0].name}`
      : `All ${list.length} packages`;
    const singles = selected.filter((s) => s.type === "test").map(singleHtml).join("");
    els.results.innerHTML = (singles ? `<h2 class="sec">Individual test${selected.filter((s) => s.type === "test").length === 1 ? "" : "s"}</h2>${singles}${list.length ? `<h2 class="sec">Packages</h2>` : ""}` : "") + list.map((x) => cardHtml(x.p, ctx)).join("");
    els.status.textContent = list.length || singles ? "" : (packages.length ? "No package includes this. Try another test." : `No packages are available in ${cities.find((c) => c.code === city)?.name || "this city"} yet.`);
    renderCompareBar();
    saveHash();
  }

  // ---------- comparison ----------
  const pkgById = (id) => packages.find((p) => String(p.id) === String(id));

  function renderCompareBar() {
    compare = compare.filter((id) => pkgById(id));
    if (!compare.length) { els.cmpBar.hidden = true; document.body.classList.remove("has-cmp"); return; }
    els.cmpBar.innerHTML = `<div class="wrap cmp-inner">
      <div class="cmp-items">${compare.map((id) => `<span class="cmp-item">${esc(pkgById(id).name)}<button class="x" data-uncmp="${esc(id)}" aria-label="Remove">×</button></span>`).join("")}</div>
      <div class="cmp-actions"><button class="clear" data-cmpclear>Clear</button><button class="btn" data-cmpopen ${compare.length < 2 ? "disabled" : ""}>${compare.length < 2 ? "Pick one more to compare" : `Compare ${compare.length} packages`}</button></div>
    </div>`;
    els.cmpBar.hidden = false;
    document.body.classList.add("has-cmp");
  }

  function openCompare() {
    const ps = compare.map(pkgById).filter(Boolean);
    if (ps.length < 2) return;
    const minPrice = Math.min(...ps.map((p) => p.price ?? Infinity));
    const maxParams = Math.max(...ps.map((p) => p.params || 0));
    const tats = ps.map(tatOf).filter((v) => v != null);
    const minTat = tats.length ? Math.min(...tats) : null;
    const minPer = Math.min(...ps.map(perParam));
    const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.join("")}</tr>`;
    const cell = (v, win) => `<td class="${win ? "win" : ""}">${v}</td>`;

    // Union of tests across the compared packages, most shared first.
    const allTests = new Map();
    for (const p of ps) for (const t of p.tests) if (!allTests.has(t.key)) allTests.set(t.key, t);
    const testRows = [...allTests.values()]
      .map((t) => ({ t, n: ps.filter((p) => p.testKeys.has(t.key)).length }))
      .sort((a, b) => b.n - a.n || a.t.name.localeCompare(b.t.name))
      .map(({ t }) => row(`${esc(t.name)}<span class="sub-p">${plural(t.params.length, "parameter")}</span>`,
        ps.map((p) => p.testKeys.has(t.key) ? `<td class="yes">✓</td>` : (covers(p, { type: "test", key: t.key }) ? `<td class="yes" title="All parameters included via another test">✓*</td>` : `<td class="no">–</td>`))));

    els.cmpBody.innerHTML = `<div class="cmp-scroll"><table class="cmp-table">
      <thead><tr><th></th>${ps.map((p) => `<th scope="col">${esc(p.name)}</th>`).join("")}</tr></thead>
      <tbody>
        ${row("Price", ps.map((p) => cell(`<b>${rupee(p.price)}</b>${discount(p) ? `<span class="sub-p">${discount(p)}% off ${rupee(p.mrp)}</span>` : ""}`, p.price === minPrice)))}
        ${row("Report TAT", ps.map((p) => cell(esc(tatLabel(p)), minTat != null && tatOf(p) === minTat)))}
        ${row("Parameters", ps.map((p) => cell(p.params || "–", p.params === maxParams)))}
        ${row("Price per parameter", ps.map((p) => cell(rupee(perParam(p)), perParam(p) === minPer && minPer !== Infinity)))}
        ${row("Tests", ps.map((p) => cell(p.tests.length)))}
        ${row("Fasting", ps.map((p) => cell(p.fasting ? "Required" : "Not needed")))}
        ${row("Sample", ps.map((p) => cell(esc(p.samples?.join(", ") || "–"))))}
        ${selected.length ? row("Your selections", ps.map((p) => cell(`${selected.filter((s) => covers(p, s)).length} of ${selected.length}`, coversAll(p)))) : ""}
        <tr class="group"><th colspan="${ps.length + 1}">Tests included</th></tr>
        ${testRows.join("")}
      </tbody></table></div>
      <p class="cmp-note">Green marks the best value in each row. ✓* means every parameter of that test is included through another test.</p>`;
    els.cmpModal.hidden = false;
    document.body.classList.add("modal-open");
  }
  function closeCompare() { els.cmpModal.hidden = true; document.body.classList.remove("modal-open"); }
  function syncChecks() {
    document.querySelectorAll("[data-cmp]").forEach((cb) => { cb.checked = compare.includes(cb.dataset.cmp); });
  }
  function toast(msg) {
    const n = document.createElement("div");
    n.className = "toast";
    n.textContent = msg;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2500);
  }

  // ---------- URL state ----------
  function saveHash() {
    const parts = [];
    if (city !== "del") parts.push("c:" + city);
    for (const s of selected) parts.push((s.type === "param" ? "p:" : "t:") + encodeURIComponent(s.key));
    history.replaceState(null, "", parts.length ? "#" + parts.join(",") : location.pathname + location.search);
  }
  function applyHash(h) {
    for (const part of (h || "").split(",").filter(Boolean)) {
      const kind = part.slice(0, 2), key = decodeURIComponent(part.slice(2));
      if (kind === "t:" && tests.has(key)) selected.push({ type: "test", key, name: tests.get(key).name });
      if (kind === "p:" && params.has(key)) selected.push({ type: "param", key, name: params.get(key).name });
    }
  }
  const hashCity = (h) => ((h || "").split(",").find((x) => x.startsWith("c:")) || "").slice(2);

  // ---------- loading ----------
  const getJson = (url, ms) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    return fetch(url, { signal: ctl.signal, cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(() => clearTimeout(timer));
  };
  const fmt = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

  function renderCities() {
    els.city.innerHTML = cities.map((c) => `<option value="${esc(c.code)}" ${c.code === city ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  }

  function loadCity(code, keepSelection) {
    const token = ++loadToken;
    city = code;
    store.set("po-city", code);
    renderCities();
    const wanted = keepSelection ? selected.map((s) => ({ ...s })) : [];
    selected = [];
    compare = [];
    packages = [];
    els.results.innerHTML = "";
    els.summary.hidden = true;
    els.picks.hidden = true;
    els.toolbar.hidden = true;
    renderCompareBar();
    els.status.textContent = "Loading packages…";

    const start = (list, label, standalone) => {
      if (token !== loadToken) return;
      packages = list.filter((p) => p.tests?.length);
      buildIndex(standalone);
      els.updated.textContent = `${label} · ${plural(packages.length, "package")} · ${plural(tests.size, "test")}`;
      if (pendingHash) { applyHash(pendingHash); pendingHash = ""; }
      // Keep the same tests when switching city, where they exist there.
      for (const s of wanted) {
        if (s.type === "test" && tests.has(s.key)) selected.push(s);
        else if (s.type === "param" && params.has(s.key)) selected.push(s);
        else if (s.type === "test") {
          const match = [...tests.values()].find((t) => norm(t.name) === norm(s.name));
          if (match) selected.push({ type: "test", key: match.key, name: match.name });
        }
      }
      render();
    };

    getJson(`${API}?query=a&city_code=${encodeURIComponent(code)}&limit=1000`, 8000)
      .then((json) => {
        const list = slimLive(json);
        if (!list.length) throw new Error("no packages in live response");
        start(list, `Live from Orange Health API, ${fmt(Date.now())}`, liveTests(json));
      })
      .catch((liveErr) => {
        if (token !== loadToken) return;
        console.warn("Live API unavailable, using saved snapshot:", liveErr.message);
        return getJson(`data/packages-${code}.json`, 15000)
          .then((data) => start(data.packages || [], `Saved from Orange Health API ${data.updatedAt ? fmt(data.updatedAt) : ""}`, data.tests || []))
          .catch(() => start([], "No data for this city"));
      })
      .catch((err) => {
        if (token === loadToken) els.status.textContent = "Could not load package data (" + err.message + ").";
      });
  }

  // ---------- events ----------
  els.q.addEventListener("input", renderSuggest);
  els.q.addEventListener("focus", () => els.q.value && renderSuggest());
  els.q.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1); }
    else if (e.key === "Enter") { e.preventDefault(); if (activeIdx >= 0) pick(activeIdx); }
    else if (e.key === "Escape") els.suggest.hidden = true;
    else if (e.key === "Backspace" && !els.q.value && selected.length) { selected.pop(); render(); }
  });
  els.suggest.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) { e.preventDefault(); pick(+li.dataset.i); }
  });
  els.city.addEventListener("change", () => loadCity(els.city.value, true));
  els.sort.addEventListener("change", render);
  els.tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]");
    if (b && b.dataset.view !== view) { view = b.dataset.view; testLimit = 60; render(); }
  });

  document.addEventListener("change", (e) => {
    const cb = e.target.closest("[data-cmp]");
    if (!cb) return;
    const id = cb.dataset.cmp;
    if (cb.checked) {
      if (compare.length >= MAX_COMPARE) { cb.checked = false; toast(`You can compare up to ${MAX_COMPARE} packages.`); return; }
      if (!compare.includes(id)) compare.push(id);
    } else compare = compare.filter((x) => x !== id);
    renderCompareBar();
  });

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t.closest("#searchBox")) els.suggest.hidden = true;
    const rm = t.closest("[data-rm]");
    if (rm) { selected.splice(+rm.dataset.rm, 1); render(); return; }
    if (t.closest("[data-clear]")) { selected = []; render(); return; }
    const un = t.closest("[data-uncmp]");
    if (un) { compare = compare.filter((x) => x !== un.dataset.uncmp); syncChecks(); renderCompareBar(); return; }
    if (t.closest("[data-cmpclear]")) { compare = []; syncChecks(); renderCompareBar(); return; }
    if (t.closest("[data-cmpopen]")) { openCompare(); return; }
    if (t.closest("[data-more]")) { testLimit += 100; render(); return; }
    if (t.closest("[data-cmpclose]") || t === els.cmpModal) { closeCompare(); return; }
    const jump = t.closest("[data-jump]");
    if (jump) {
      const card = document.getElementById("pkg-" + jump.dataset.jump);
      if (card) {
        card.classList.add("open", "flash");
        card.querySelector("[data-toggle]").textContent = "Hide tests and parameters";
        card.scrollIntoView({ behavior: "smooth", block: "start" });
        setTimeout(() => card.classList.remove("flash"), 1500);
      }
      return;
    }
    const tg = t.closest("[data-toggle]");
    if (tg) {
      const card = tg.closest(".card");
      const open = card.classList.toggle("open");
      tg.setAttribute("aria-expanded", open);
      tg.textContent = open ? "Hide tests and parameters" : "View tests and parameters";
    }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !els.cmpModal.hidden) closeCompare(); });

  // ---------- start ----------
  getJson("data/cities.json?v=" + Date.now(), 8000)
    .then((d) => {
      if (!Array.isArray(d.cities)) return;
      cities = FALLBACK_CITIES.map((c) => d.cities.find((x) => x.name === c.name) || c);
    })
    .catch(() => {})
    .finally(() => {
      const want = hashCity(pendingHash) || store.get("po-city") || "del";
      const code = cities.some((c) => c.code === want) ? want : (cities.find((c) => c.code === "del") || cities[0]).code;
      loadCity(code, false);
      els.q.focus();
    });
})();
