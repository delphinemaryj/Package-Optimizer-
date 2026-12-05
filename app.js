(() => {
  "use strict";

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rupee = (n) => (n == null || !isFinite(n) ? "–" : "₹" + Math.round(n).toLocaleString("en-IN"));
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

  const API = "https://cerebro.orangehealth.in/api/v3/search/aggregated";
  const CITIES = [
    { code: "blr", name: "Bangalore" }, { code: "mum", name: "Mumbai" }, { code: "hyd", name: "Hyderabad" },
    { code: "pnq", name: "Pune" }, { code: "del", name: "NCR" },
  ];
  const MAX_COMPARE = 3;
  const COMMON = ["CBC", "HbA1c", "TFT", "Vitamin D", "Vitamin B12", "Lipid Profile", "LFT", "KFT", "Iron", "Urine"];

  // Short names the catalogue doesn't always spell out -> words in real names.
  const SYNONYMS = {
    gtt: ["glucose tolerance", "glucose challenge"], ogtt: ["glucose tolerance", "glucose challenge"],
    "glucose tolerance": ["glucose tolerance", "glucose challenge"], gct: ["glucose challenge"], ogct: ["glucose challenge"],
    sugar: ["glucose", "sugar"], "blood sugar": ["glucose", "blood sugar"],
    cbc: ["complete blood count", "haemogram", "hemogram"], kft: ["kidney function", "renal function"],
    rft: ["renal function", "kidney function"], lft: ["liver function"], tft: ["thyroid function", "thyroid profile"],
    thyroid: ["thyroid"], vit: ["vitamin"], "vit d": ["vitamin d"], "vit b12": ["vitamin b12"], b12: ["vitamin b12"],
    pct: ["procalcitonin"], crp: ["c reactive protein", "crp"], esr: ["erythrocyte sedimentation", "esr"],
    hba1c: ["hba1c", "glycosylated"], psa: ["prostate specific antigen", "psa"], ua: ["uric acid"],
    iron: ["iron"], urine: ["urine"], lipid: ["lipid"],
  };

  const GROUPS = [
    { k: "all", l: "All", f: () => true },
    { k: "men", l: "Men", f: (p) => isMale(p) },
    { k: "women", l: "Women", f: (p) => isFemale(p) || /pcod|pcos|antenatal|women|woman|female/i.test(p.name) },
    { k: "full", l: "Full body", f: (p) => /full body|comprehensive|complete health/i.test(p.name) },
    { k: "senior", l: "Senior citizen", f: (p) => /senior|elder/i.test(p.name) },
    { k: "kids", l: "Kids", f: (p) => isKids(p) },
    { k: "preg", l: "Pregnancy & fertility", f: (p) => /antenatal|pregnan|fertility|pcod|pcos/i.test(p.name) },
    { k: "diab", l: "Diabetes", f: (p) => /diabet|glucose|sugar/i.test(p.name) },
    { k: "heart", l: "Heart", f: (p) => /heart|cardiac|lipid/i.test(p.name) },
    { k: "thyroid", l: "Thyroid", f: (p) => /thyroid/i.test(p.name) },
    { k: "weight", l: "Weight & nutrition", f: (p) => /vitamin|weight|nutrition|glp|gut|intolerance|obesity/i.test(p.name) },
    { k: "fever", l: "Fever & infection", f: (p) => /fever|dengue|malaria|typhoid|influenza|flu|covid|infection|std/i.test(p.name) },
    { k: "allergy", l: "Allergy", f: (p) => /allerg|immunocap/i.test(p.name) },
    { k: "cancer", l: "Cancer", f: (p) => /cancer|chemo|tumou?r/i.test(p.name) },
    { k: "hair", l: "Hair & skin", f: (p) => /hair|skin/i.test(p.name) },
  ];
  const isKids = (p) => /child|kid|infant|paediatric|pediatric/i.test(p.name);
  const isMale = (p) => /^male$|^men$/i.test(p.gender || "") || /\bmen\b|\bman\b|\bmale\b|men's/i.test(p.name);
  const isFemale = (p) => /^female$|^women$/i.test(p.gender || "") || /\bwomen\b|\bwoman\b|\bfemale\b|women's/i.test(p.name);

  // ---------- patient slots ----------
  // Agents handle three chats at once. Each slot keeps its own contact number, city,
  // cart and Smart Plan tests. Kept only in this browser (localStorage), never sent anywhere,
  // and wiped by Clear or after 12 hours without changes.
  const SLOT_N = 3, SLOT_TTL = 12 * 36e5;
  const blankSlot = (city) => ({ phone: "", city: city || "del", cart: [], selected: [], onlyPkg: null, reply: "", n: 0, total: 0, src: "", sig: "", at: 0 });
  function loadSlots() {
    let s = store.get("po-slots", null);
    if (!Array.isArray(s) || s.length !== SLOT_N) {
      s = Array.from({ length: SLOT_N }, () => blankSlot(store.get("po-city", "del")));
      s[0].cart = store.get("po-cart", []); // carry over the old single cart
    }
    try { localStorage.removeItem("po-cart"); } catch {}
    const now = Date.now();
    return s.map((x) => {
      const b = { ...blankSlot(), ...x };
      if (!CITIES.some((c) => c.code === b.city)) b.city = "del";
      return b.at && now - b.at > SLOT_TTL ? blankSlot(b.city) : b;
    });
  }
  const SLOTS = loadSlots();
  const ACTIVE = Math.min(SLOT_N - 1, Math.max(0, Number(store.get("po-active", 0)) || 0));

  // ---------- state ----------
  const S = {
    city: "del", view: "finder",
    packages: [], tests: new Map(), params: new Map(), lg: 3, live: false,
    selected: SLOTS[ACTIVE].selected,  // finder: [{type:"test"|"param", key, name}]
    onlyPkg: SLOTS[ACTIVE].onlyPkg,    // finder: limit to one package id
    compare: store.get("po-compare", []).map(String),
    slots: SLOTS, active: ACTIVE, dataCity: null,
    cart: SLOTS[ACTIVE].cart,  // active patient's cart: [{k:"p"|"t", id}]
    group: store.get("po-group", "all"),
    lookupKey: null, lookupLimit: 60,
    open: new Set(),           // expanded card ids
  };
  let loadToken = 0;

  // ---------- TAT ----------
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const isDateStr = (s) => /\d{1,2}\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(s || "") && !/hour|hr|min/i.test(s || "");
  function hoursFromString(s) {
    if (!s) return null;
    const t = String(s).toLowerCase();
    const d = t.match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
    if (d && isDateStr(t)) {
      const now = new Date();
      let when = new Date(now.getFullYear(), MONTHS.indexOf(d[2]), Number(d[1]), 20, 0);
      if (when < now - 864e5 * 30) when.setFullYear(now.getFullYear() + 1);
      return Math.max(1, Math.round((when - now) / 36e5));
    }
    if (/same\s*day/.test(t)) return 12;
    if (/next\s*day/.test(t)) return 24;
    const m = t.match(/(\d+(?:\.\d+)?)\s*(min|hr|hour|h\b|day|d\b|week)/);
    if (!m) return null;
    const n = Number(m[1]), u = m[2];
    return u.startsWith("min") ? n / 60 : u.startsWith("d") ? n * 24 : u.startsWith("w") ? n * 168 : n;
  }
  // TAT in hours = lab TAT + logistics (pickup) TAT, both from the API.
  const tatH = (x) => (x && x.labTat != null ? x.labTat + S.lg : hoursFromString(x?.tat));
  const hLabel = (h) => (h == null ? "" : h <= 48 ? plural(Math.round(h), "hour") : plural(Math.ceil(h / 24), "day"));
  function tatText(x) {
    const h = tatH(x);
    const base = hLabel(h) || x?.tat || "";
    const by = x?.tat && isDateStr(x.tat) ? ` · by ${x.tat}` : "";
    return base ? base + by : "Not listed";
  }
  const tatTag = (x) => `<span class="tag tat">${CLOCK}TAT ${esc(tatText(x))}</span>`;

  // ---------- data ----------
  const splitAlias = (a) => (Array.isArray(a) ? a : []).flatMap((x) => String(x || "").split("|")).map((x) => x.trim()).filter(Boolean);
  const slimTest = (x) => ({
    id: x.id ?? x.orangeTestId ?? x.testName, name: (x.testName || x.name || "").trim(), alias: splitAlias(x.testAlias),
    price: num(x.consumerPrice), mrp: num(x.strikeOffPrice), fasting: !!Number(x.isFastingRequired || 0),
    tat: x.labTatString || x.appTatInformation?.tat_string || null, labTat: num(x.labTat),
    params: (x.parameters || []).map((y) => (typeof y === "string" ? y : y?.name)).filter(Boolean),
    samples: Array.isArray(x.collectableSample) ? x.collectableSample : [],
  });
  const dead = (x) => x.status === 0 || x.status === "0" || /inactive/i.test(String(x.status ?? ""));
  function fromLive(json) {
    const seen = new Set();
    const packages = (json.packages || []).filter((p) => {
      const k = String(p.id ?? p.orangePackageId);
      if (!Array.isArray(p.testsMetadata) || !p.testsMetadata.length || seen.has(k) || p.isCampSpecific || dead(p)) return false;
      seen.add(k); return true;
    }).map((p) => ({
      id: p.id ?? p.orangePackageId, name: (p.packageName || "").trim(), price: num(p.consumerPrice), mrp: num(p.totalTestsPrice),
      params: num(p.numberOfParameters), fasting: !!Number(p.isFastingRequired || 0), gender: p.genderDescription || null,
      tat: p.labTatString || p.appTatInformation?.tat_string || null, labTat: num(p.labTat),
      samples: Array.isArray(p.collectableSample) ? p.collectableSample : [], tests: p.testsMetadata.map(slimTest),
    }));
    const tseen = new Set();
    const tests = (json.tests || []).filter((t) => {
      const k = String(t.id ?? t.orangeTestId);
      if (!t.testName || tseen.has(k) || dead(t)) return false;
      tseen.add(k); return true;
    }).map(slimTest);
    return { packages, tests, logisticTat: num(json.logisticTat) };
  }

  const testKey = (t) => (t.id != null && t.id !== "" ? "id:" + t.id : "n:" + norm(t.name));
  function addParams(key, list, set) {
    for (const pr of list || []) {
      const n = norm(pr);
      if (!n) continue;
      if (set) set.add(n);
      let pe = S.params.get(n);
      if (!pe) S.params.set(n, (pe = { name: pr, testKeys: new Set() }));
      pe.testKeys.add(key);
    }
  }
  function build(data) {
    S.lg = data.logisticTat ?? 3;
    S.tests = new Map();
    S.params = new Map();
    for (const t of data.tests || []) {
      const key = testKey(t);
      if (S.tests.has(key)) continue;
      S.tests.set(key, { ...t, key, pkgCount: 0, standalone: true });
      addParams(key, t.params);
    }
    S.packages = (data.packages || []).filter((p) => p.tests?.length && p.name);
    for (const p of S.packages) {
      p.testKeys = new Set();
      p.paramSet = new Set();
      for (const t of p.tests) {
        t.key = testKey(t);
        p.testKeys.add(t.key);
        let e = S.tests.get(t.key);
        if (!e) S.tests.set(t.key, (e = { ...t, pkgCount: 0, standalone: false }));
        e.pkgCount++;
        addParams(t.key, t.params, p.paramSet);
        p.paramSet.add(norm(t.name));
      }
      if (!p.params) p.params = p.paramSet.size;
    }
  }

  // ---------- coverage & cost ----------
  // "full" when the package lists the test or has all its parameters,
  // "part" when it has some of them, otherwise null.
  function coverage(p, sel) {
    if (sel.type === "param") return p.paramSet.has(sel.key) ? "full" : null;
    if (p.testKeys.has(sel.key)) return "full";
    const t = S.tests.get(sel.key);
    if (!t || !t.params.length) return null;
    const have = t.params.filter((pr) => p.paramSet.has(norm(pr))).length;
    return have === t.params.length ? "full" : have > 0 ? "part" : null;
  }
  function soloTest(sel) {
    if (sel.type === "test") return S.tests.get(sel.key) || null;
    let best = null;
    for (const k of S.params.get(sel.key)?.testKeys || []) {
      const t = S.tests.get(k);
      if (t?.price != null && (!best || t.price < best.price)) best = t;
    }
    return best;
  }
  const soloCost = (sel) => soloTest(sel)?.price ?? null;
  const discount = (p) => (p.mrp && p.price && p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0);
  const perParam = (p) => (p.price && p.params ? p.price / p.params : Infinity);

  function planFor(p) {
    const missing = S.selected.filter((s) => coverage(p, s) !== "full");
    const costs = missing.map(soloCost);
    if (costs.some((c) => c == null)) return null;
    const hs = [tatH(p), ...missing.map((m) => tatH(soloTest(m)))].filter((h) => h != null);
    return { p, missing, addCost: costs.reduce((a, b) => a + b, 0), total: (p.price ?? 0) + costs.reduce((a, b) => a + b, 0), h: hs.length ? Math.max(...hs) : null };
  }
  function soloPlan() {
    const costs = S.selected.map(soloCost);
    if (!S.selected.length || costs.some((c) => c == null)) return null;
    const hs = S.selected.map((s) => tatH(soloTest(s))).filter((h) => h != null);
    return { total: costs.reduce((a, b) => a + b, 0), h: hs.length ? Math.max(...hs) : null };
  }

  // ---------- search ----------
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
  function testScore(t, q, words) {
    const syn = (SYNONYMS[q] || []).some((x) => norm(t.name).includes(x) || t.alias.some((a) => norm(a).includes(x))) ? 58 : 0;
    return Math.max(score(t.name, q, words), ...t.alias.map((a) => score(a, q, words) - 5), syn);
  }
  function searchTests(raw, limit) {
    const q = norm(raw);
    if (!q) return [];
    const words = q.split(" ");
    const out = [];
    for (const t of S.tests.values()) {
      const s = testScore(t, q, words);
      if (s > 0) out.push({ t, s: s + Math.min(t.pkgCount, 10) / 10 + (t.standalone ? 0.5 : 0) });
    }
    return out.sort((a, b) => b.s - a.s || a.t.name.localeCompare(b.t.name)).slice(0, limit).map((x) => x.t);
  }
  function searchPackages(raw, limit) {
    const q = norm(raw);
    if (!q) return [];
    const words = q.split(" ");
    const syn = SYNONYMS[q] || [];
    return S.packages.map((p) => ({ p, s: Math.max(score(p.name, q, words), syn.some((x) => norm(p.name).includes(x)) ? 55 : 0) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || (a.p.price ?? 0) - (b.p.price ?? 0)).slice(0, limit).map((x) => x.p);
  }
  function highlight(name, raw) {
    const q = raw.trim();
    const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return esc(name);
    return esc(name.slice(0, i)) + "<mark>" + esc(name.slice(i, i + q.length)) + "</mark>" + esc(name.slice(i + q.length));
  }

  // Generic dropdown for a search input.
  function attachSuggest(input, box, getItems, onPick) {
    let items = [], idx = -1;
    const show = () => {
      const raw = input.value;
      items = raw.trim() ? getItems(raw) : [];
      idx = items.length ? 0 : -1;
      if (!raw.trim()) { box.hidden = true; return; }
      box.innerHTML = items.length
        ? items.map((it, i) => `<li role="option" data-i="${i}" aria-selected="${i === idx}"><span><span class="k ${it.kind === "Package" ? "pkg" : ""}">${it.kind}</span>${highlight(it.name, raw)}</span><span class="m">${esc(it.meta || "")}</span></li>`).join("")
        : `<li class="empty">${S.packages.length ? `Nothing matches “${esc(raw)}”` : "Loading packages for this city, one moment…"}</li>`;
      box.hidden = false;
    };
    const move = (d) => {
      if (!items.length) return;
      idx = (idx + d + items.length) % items.length;
      [...box.children].forEach((li, i) => li.setAttribute("aria-selected", i === idx));
      box.children[idx]?.scrollIntoView({ block: "nearest" });
    };
    const pick = (i) => { const it = items[i]; if (!it) return; input.value = ""; box.hidden = true; onPick(it); };
    input.addEventListener("input", show);
    input.addEventListener("focus", () => input.value && show());
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); if (idx >= 0) pick(idx); }
      else if (e.key === "Escape") box.hidden = true;
    });
    box.addEventListener("mousedown", (e) => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
    document.addEventListener("click", (e) => { if (!e.target.closest(".search")) box.hidden = true; });
  }

  // ---------- shared package card ----------
  function testsDetail(p, hitKeys, hitParams) {
    return p.tests.map((t) => {
      const hit = hitKeys.has(t.key);
      const meta = [plural(t.params.length, "parameter"), t.price ? rupee(t.price) + " alone" : ""].filter(Boolean).join(" · ");
      return `<div class="test ${hit ? "hit" : ""}"><div class="test-h"><span>${esc(t.name)}</span><span>${meta}</span></div>${t.params.length ? `<ul class="params">${t.params.map((pr) => `<li class="${hit || hitParams.has(norm(pr)) ? "hit" : ""}">${esc(pr)}</li>`).join("")}</ul>` : ""}</div>`;
    }).join("");
  }
  function pkgCard(p, o = {}) {
    const off = discount(p);
    const inCmp = S.compare.includes(String(p.id));
    const open = S.open.has(String(p.id));
    const hitKeys = new Set(), hitParams = new Set();
    let matched = "";
    if (o.finder && S.selected.length) {
      const cells = S.selected.map((s) => {
        const c = coverage(p, s);
        if (s.type === "test" && c === "full") hitKeys.add(s.key);
        if (s.type === "param") hitParams.add(s.key);
        if (s.type === "test" && c) for (const pr of S.tests.get(s.key)?.params || []) hitParams.add(norm(pr));
        return `<span class="mt ${c === "full" ? "" : c === "part" ? "part" : "miss"}">${c === "full" ? "✓" : c === "part" ? "◐" : "✕"} ${esc(s.name)}${c === "part" ? " (partial)" : ""}</span>`;
      }).join("");
      const plan = planFor(p);
      const addon = plan && plan.missing.length ? `<span class="addon">+ ${rupee(plan.addCost)} for ${plan.missing.map((m) => esc(m.name)).join(", ")} = <b>${rupee(plan.total)}</b> total</span>` : "";
      matched = `<div class="matched">${cells}${addon}</div>`;
    }
    const badges = [];
    if (o.best) badges.push(`<span class="badge best">${esc(o.best)}</span>`);
    if (isKids(p)) badges.push(`<span class="badge kids">Kids</span>`);
    if (isMale(p) && !isFemale(p)) badges.push(`<span class="badge">Men</span>`);
    if (isFemale(p) && !isMale(p)) badges.push(`<span class="badge">Women</span>`);
    return `<article class="card ${o.best ? "best" : ""}" id="pkg-${esc(p.id)}">
      <div class="card-top">
        <div>
          ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
          <h3>${esc(p.name)}</h3>
          <div class="tags">${tatTag(p)}<span class="tag tests">${plural(p.tests.length, "test")}</span><span class="tag params">${plural(p.params || 0, "parameter")}</span>${perParam(p) !== Infinity ? `<span class="tag">${rupee(perParam(p))} per parameter</span>` : ""}<span class="tag">${p.fasting ? "Fasting needed" : "No fasting"}</span></div>
        </div>
        <div class="price"><span class="now">${rupee(p.price)}</span>${off ? `<span class="mrp">${rupee(p.mrp)}</span><span class="off">${off}% off</span>` : ""}</div>
      </div>
      ${matched}
      ${isKids(p) ? `<p class="warn"><b>Kids' package.</b>&nbsp;Check the patient's age before offering it.</p>` : ""}
      <div class="actions">
        ${o.check ? `<button class="btn" data-check="${esc(p.id)}">Check tests against this package</button>` : ""}
        <button class="btn ghost ${inCmp ? "on" : ""}" data-cmp="${esc(p.id)}">${inCmp ? "✓ In compare" : "+ Compare"}</button>
        ${cartBtn("p", p.id)}
        <button class="btn copy" data-copypkg="p:${esc(p.id)}">Copy details</button>
      </div>
      <button class="more" data-open="${esc(p.id)}" aria-expanded="${open}">${open ? "Hide tests and parameters" : `See all ${plural(p.tests.length, "test")} and ${plural(p.params || 0, "parameter")}`}</button>
      ${open ? `<div class="detail">${testsDetail(p, hitKeys, hitParams)}</div>` : ""}
    </article>`;
  }
  function testCard(t) {
    const off = t.mrp && t.price && t.mrp > t.price ? Math.round((1 - t.price / t.mrp) * 100) : 0;
    return `<article class="card single">
      <div class="card-top">
        <div>
          <div class="badges"><span class="badge single">Individual test</span>${t.pkgCount ? `<span class="badge">In ${plural(t.pkgCount, "package")}</span>` : `<span class="badge partial">Not in any package</span>`}</div>
          <h3>${esc(t.name)}</h3>
          <div class="tags">${tatTag(t)}<span class="tag params">${plural(t.params.length, "parameter")}</span><span class="tag">${t.fasting ? "Fasting needed" : "No fasting"}</span>${t.samples?.length ? `<span class="tag">${esc(t.samples.join(", "))}</span>` : ""}</div>
        </div>
        <div class="price"><span class="now">${rupee(t.price)}</span>${off ? `<span class="mrp">${rupee(t.mrp)}</span><span class="off">${off}% off</span>` : ""}</div>
      </div>
      ${t.params.length ? `<ul class="params" style="margin-top:10px">${t.params.map((pr) => `<li>${esc(pr)}</li>`).join("")}</ul>` : ""}
      <div class="actions">${cartBtn("t", t.key)}<button class="btn copy" data-copypkg="t:${esc(t.key)}">Copy details</button></div>
    </article>`;
  }

  // ---------- FINDER ----------
  const genderOk = (p) => {
    const g = $("gender").value;
    if (g === "any") return true;
    return g === "male" ? !(isFemale(p) && !isMale(p)) : !(isMale(p) && !isFemale(p));
  };
  function renderFinder() {
    // chips
    $("chips").innerHTML = (S.onlyPkg ? `<span class="chip pkg">Only: ${esc(pkgById(S.onlyPkg)?.name || "")}<button class="x" data-unonly aria-label="Show all packages">×</button></span>` : "") +
      S.selected.map((s, i) => `<span class="chip ${s.type === "param" ? "param" : ""}">${esc(s.name)}<button class="x" data-rm="${i}" aria-label="Remove ${esc(s.name)}">×</button></span>`).join("") +
      (S.selected.length > 1 ? `<button class="linkbtn" data-clear>Clear all</button>` : "");
    if ($("quickWrap")) $("quickWrap").hidden = S.selected.length > 0;

    let pool = S.packages.filter(genderOk);
    if (S.onlyPkg) pool = pool.filter((p) => String(p.id) === String(S.onlyPkg));
    const sel = S.selected;
    let rows = pool.map((p) => {
      const cov = sel.map((s) => coverage(p, s));
      return { p, full: cov.filter((c) => c === "full").length, any: cov.filter(Boolean).length, plan: sel.length ? planFor(p) : null };
    });
    const fullRows = rows.filter((r) => r.full === sel.length);
    let note = "";
    if (sel.length) {
      if ($("partial").checked || !fullRows.length) {
        rows = rows.filter((r) => r.any > 0);
        if (!$("partial").checked && fullRows.length === 0 && rows.length) note = "No package covers everything, so packages that cover some of it are shown.";
      } else rows = fullRows;
    }

    // best plan panel
    renderPlan(pool);

    // individual tests for the selection
    const singles = sel.filter((s) => s.type === "test").map((s) => S.tests.get(s.key)).filter(Boolean);
    $("singles").innerHTML = singles.length ? `<h2 class="sec">Individual test${singles.length > 1 ? "s" : ""}</h2><div class="list">${singles.map(testCard).join("")}</div>` : "";

    // sort
    const sort = $("sort").value;
    const price = (r) => r.p.price ?? 1e12, total = (r) => r.plan?.total ?? price(r), tat = (r) => tatH(r.p) ?? 1e9;
    rows.sort((a, b) =>
      sort === "price" ? price(a) - price(b) :
      sort === "tat" ? tat(a) - tat(b) || price(a) - price(b) :
      sort === "params" ? (b.p.params || 0) - (a.p.params || 0) || price(a) - price(b) :
      sort === "value" ? perParam(a.p) - perParam(b.p) :
      b.full - a.full || total(a) - total(b));

    const bestId = sel.length ? S._bestId : null;
    $("listTitle").textContent = sel.length
      ? `${plural(rows.length, "package")} ${$("partial").checked || note ? "match" + (rows.length === 1 ? "es" : "") : "include" + (rows.length === 1 ? "s" : "")} ${sel.length > 1 ? "your tests" : sel[0].name}`
      : `All ${rows.length} packages`;
    $("list").innerHTML = (note ? `<p class="hint">${note}</p>` : "") + rows.map((r) => pkgCard(r.p, { finder: true, best: String(r.p.id) === String(bestId) ? "Best plan" : "" })).join("");
    $("status").textContent = rows.length || singles.length ? "" : sel.length ? "No package includes this. Book it as an individual test." : S.packages.length ? "" : "No packages found for this city.";
  }
  // A package the agent picked ("Only:" chip) plus any tests added on top.
  function chosenPlan() {
    const p = S.onlyPkg && pkgById(S.onlyPkg);
    if (!p) return null;
    const lines = S.selected.map((s, i) => {
      const cov = coverage(p, s), t = soloTest(s);
      return { s, i, cov, t, cost: cov === "full" ? 0 : t?.price ?? null };
    });
    const extra = lines.filter((l) => l.cov !== "full");
    const total = (p.price ?? 0) + extra.reduce((a, l) => a + (l.cost ?? 0), 0);
    const hs = [tatH(p), ...extra.map((l) => tatH(l.t))].filter((h) => h != null);
    // Other packages that cover everything in this package plus the added tests.
    const need = [...p.tests.map((t) => ({ type: "test", key: t.key })), ...S.selected];
    const others = S.packages.filter((q) => q !== p && !isKids(q) && q.price != null && need.every((x) => coverage(q, x) === "full"))
      .sort((a, b) => a.price - b.price).slice(0, 2);
    return { p, lines, extra, total, h: hs.length ? Math.max(...hs) : null, others, priced: extra.every((l) => l.cost != null) };
  }
  function renderChosenPlan() {
    const c = chosenPlan();
    const { p } = c;
    const inPkg = c.lines.filter((l) => l.cov === "full");
    const rows = [`<li><span>${esc(p.name)} (package)</span><b>${rupee(p.price)}</b></li>`,
      ...c.lines.map((l) => l.cov === "full"
        ? `<li class="incl"><span>${esc(l.s.name)} <em>already included</em></span><b><s>${rupee(l.t?.price)}</s> ₹0</b></li>`
        : `<li><span>+ ${esc(l.t?.name || l.s.name)} (individual)${l.cov === "part" ? " <em class=\"part\">partly in package</em>" : ""}</span><b>${l.cost == null ? "No price" : rupee(l.cost)}</b></li>`)];
    const alarm = inPkg.length ? `<div class="alarm" role="alert"><p class="alarm-h">⚠️ Overlapping tests</p>${inPkg.map((l) => `<p><b>${esc(l.s.name)}</b> is already included in <b>${esc(p.name)}</b>. No need to add it separately. <button class="linkbtn" data-rm="${l.i}">Remove</button></p>`).join("")}</div>` : "";
    const other = c.others.map((q) => {
      const d = q.price - c.total;
      return `<li><span><b>${esc(q.name)}</b> covers all of this</span><b>${rupee(q.price)}</b><span class="sugg-diff ${d < 0 ? "good" : ""}">${d < 0 ? `Save ${rupee(-d)}` : d === 0 ? "Same price" : `${rupee(d)} more`}</span><button class="linkbtn add" data-check="${esc(q.id)}">Use instead</button></li>`;
    }).join("");
    $("plan").innerHTML = `${alarm}<p class="eyebrow">Plan for ${esc(p.name)}${c.extra.length ? ` + ${plural(c.extra.length, "test")}` : ""}</p>
      <div class="plan-total">${rupee(c.total)}</div>
      <ul class="plan-lines">${rows.join("")}<li><span>Report time</span><b>${esc(hLabel(c.h) || "Not listed")}</b></li></ul>
      ${c.priced ? "" : `<p class="plan-note">One of the tests has no individual price, so it isn't in the total.</p>`}
      ${S.selected.length ? "" : `<p class="plan-note">Add the customer's other tests to see the combined price.</p>`}
      ${other ? `<div class="paired other-pk"><p class="up-h">Other packages with everything</p><ul>${other}</ul></div>` : ""}`;
    $("plan").insertAdjacentHTML("beforeend", pairedHtml());
  }
  function renderPlan(pool) {
    const sel = S.selected;
    S._bestId = null;
    if (S.onlyPkg && pkgById(S.onlyPkg)) { renderChosenPlan(); return; }
    if (!sel.length) {
      $("plan").innerHTML = `<p class="eyebrow">Best plan</p><h3>Add a test to start</h3><p>You'll see every package that contains it, plus the cheapest way to cover all the tests you add: one package, a package plus add-on tests, or the tests on their own.</p>`;
      return;
    }
    // Kids' packages are age-restricted, so leave them out of the best plan
    // unless the user picked one.
    const plans = pool.filter((p) => !isKids(p) || String(p.id) === String(S.onlyPkg)).map(planFor).filter(Boolean).sort((a, b) => a.total - b.total || (a.h ?? 1e9) - (b.h ?? 1e9));
    const solo = soloPlan();
    const best = plans[0];
    const fullOnly = plans.filter((x) => !x.missing.length);
    const many = sel.length > 1;
    if (best && (!solo || best.total <= solo.total)) {
      S._bestId = best.p.id;
      const lines = [`<li><span>${esc(best.p.name)}</span><b>${rupee(best.p.price)}</b></li>`, ...best.missing.map((m) => `<li><span>+ ${esc(soloTest(m).name)} (individual)</span><b>${rupee(soloCost(m))}</b></li>`)];
      const alt = !best.missing.length || !fullOnly.length ? "" : `<div class="alt">One package that covers everything: <b>${esc(fullOnly[0].p.name)}</b> at ${rupee(fullOnly[0].total)}.</div>`;
      $("plan").innerHTML = `<p class="eyebrow">Best plan for ${many ? plural(sel.length, "test") : esc(sel[0].name)}</p>
        <div class="plan-total">${rupee(best.total)}</div>
        ${solo && solo.total > best.total ? `<span class="save">Saves ${rupee(solo.total - best.total)} vs booking ${many ? "the tests" : "it"} individually (${rupee(solo.total)})</span>` : ""}
        <ul class="plan-lines">${lines.join("")}<li><span>Report time</span><b>${esc(hLabel(best.h) || "Not listed")}</b></li></ul>
        <p class="plan-note">${best.missing.length ? "No single package covers everything, so the missing tests are added on." : `This package covers ${many ? "all of them" : "it"}, plus ${plural(Math.max(0, best.p.tests.length - sel.filter((s) => s.type === "test").length), "other test")}.`}</p>
        <button class="btn ghost" data-jump="${esc(best.p.id)}">View package</button>${alt}<p class="plan-note" style="margin-top:10px">Kids' packages are left out of the best plan.</p>`;
    } else if (solo) {
      $("plan").innerHTML = `<p class="eyebrow">Best plan for ${many ? plural(sel.length, "test") : esc(sel[0].name)}</p>
        <div class="plan-total">${rupee(solo.total)}</div>
        <ul class="plan-lines">${sel.map((s) => `<li><span>${esc(soloTest(s).name)} (individual)</span><b>${rupee(soloCost(s))}</b></li>`).join("")}<li><span>Report time</span><b>${esc(hLabel(solo.h) || "Not listed")}</b></li></ul>
        <p class="plan-note">${best ? `Cheaper than any package. The cheapest package option is ${esc(best.p.name)}${best.missing.length ? " with add-ons" : ""} at ${rupee(best.total)}.` : `No package includes ${many ? "these tests" : "this test"}, so book ${many ? "them" : "it"} individually.`}</p>${upsell(best, solo)}`;
    } else {
      $("plan").innerHTML = `<p class="eyebrow">Best plan</p><h3>Price not available</h3><p>One of the tests has no individual price, so a full plan can't be worked out.</p>`;
       }
    $("plan").insertAdjacentHTML("beforeend", pairedHtml());
    const alarm = overlapAlarm();
    if (alarm) $("plan").insertAdjacentHTML("afterbegin", alarm);
  }
  // Parameters already measured by the picked tests.
  function selectedParams() {
    return new Set(S.selected.flatMap((s) => (s.type === "param" ? [s.key] : (S.tests.get(s.key)?.params || []).map(norm))));
  }
  // A test the picked tests don't already measure.
  function isExtra(t, selKeys, selParams) {
    if (selKeys.has(t.key)) return false;
    return !(t.params.length && t.params.every((pr) => selParams.has(norm(pr))));
  }
  // Individual tests win, but the cheapest package is close in price: show what it adds.
  function upsell(best, solo) {
    if (!best || !solo) return "";
    const diff = best.total - solo.total;
    if (diff < 0 || diff > Math.max(300, solo.total * 0.3)) return "";
    const selKeys = new Set(S.selected.filter((s) => s.type === "test").map((s) => s.key));
    const extra = best.p.tests.filter((t) => isExtra(t, selKeys, selectedParams()));
    if (!extra.length) return "";
    const shown = extra.slice(0, 4).map((t) => esc(t.name)).join(", ");
    return `<div class="upsell"><p class="up-h">${diff ? `For ${rupee(diff)} more` : "For the same price"}</p>
      <p><b>${esc(best.p.name)}</b>${best.missing.length ? " with add-ons" : ""} also covers ${shown}${extra.length > 4 ? ` and ${plural(extra.length - 4, "more test")}` : ""}.</p>
      <button class="btn ghost" data-useplan="${esc(best.p.id)}">Add package to cart</button></div>`;
  }
  // Tests most often packaged together with the picked ones, across this city's packages.
  function pairedTests(limit) {
    const selKeys = new Set(S.selected.filter((s) => s.type === "test").map((s) => s.key));
    const selParams = selectedParams();
    // Leave out what the chosen package already has.
    const chosen = S.onlyPkg && pkgById(S.onlyPkg);
    if (chosen) { chosen.testKeys.forEach((k) => selKeys.add(k)); chosen.paramSet.forEach((n) => selParams.add(n)); }
    const count = new Map();
    for (const p of S.packages) {
      if (isKids(p) || !S.selected.some((s) => coverage(p, s) === "full")) continue;
      for (const k of p.testKeys) count.set(k, (count.get(k) || 0) + 1);
    }
    return [...count].map(([k, n]) => ({ t: S.tests.get(k), n }))
      .filter((x) => x.t && x.t.price != null && x.n >= 2 && isExtra(x.t, selKeys, selParams))
      .sort((a, b) => b.n - a.n || a.t.price - b.t.price).slice(0, limit).map((x) => x.t);
  }
  function pairedHtml() {
    const list = S.selected.length ? pairedTests(4) : [];
    if (!list.length) return "";
    return `<div class="paired"><p class="up-h">Often added with ${S.selected.length > 1 ? "these" : "this"}</p><ul>${list.map((t) =>
      `<li><span>${esc(t.name)}</span><b>${rupee(t.price)}</b><button class="linkbtn add" data-addsel="${esc(t.key)}" aria-label="Add ${esc(t.name)}">+ Add</button></li>`).join("")}</ul></div>`;
  }
  // Picked tests that are already inside another picked test (e.g. ESR inside CBP).
  function selectionOverlaps() {
    const sel = S.selected;
    const ps = sel.map((x) => {
      if (x.type === "param") return new Set([x.key]);
      const t = S.tests.get(x.key);
      return new Set((t?.params || []).map(norm));
    });
    const out = [];
    sel.forEach((x, i) => {
      if (!ps[i].size) return;
      const j = sel.findIndex((y, k) => k !== i && [...ps[i]].every((n) => ps[k].has(n)) && (ps[k].size > ps[i].size || k < i));
      if (j >= 0) out.push({ i, inner: x, outer: sel[j], save: soloCost(x) });
    });
    return out;
  }
  function overlapAlarm() {
    const ov = selectionOverlaps();
    if (!ov.length) return "";
    return `<div class="alarm" role="alert"><p class="alarm-h">⚠️ Overlapping tests</p>${ov.map((o) => `<p><b>${esc(o.inner.name)}</b> is already included in <b>${esc(o.outer.name)}</b>.${o.save ? ` Remove it to save ${rupee(o.save)}.` : ""} <button class="linkbtn" data-rm="${o.i}">Remove</button></p>`).join("")}</div>`;
  }
  function addSelection(s) {
    if (!S.selected.some((x) => x.type === s.type && x.key === s.key)) S.selected.push(s);
    go("finder");
  }

  // ---------- LOOKUP ----------
  function renderLookup() {
    const raw = $("tq").value;
    const list = raw.trim() ? searchTests(raw, 200) : [...S.tests.values()].sort((a, b) => a.name.localeCompare(b.name));
    if (!S.lookupKey || !S.tests.has(S.lookupKey)) S.lookupKey = raw.trim() && list[0] ? list[0].key : null;
    $("tcount").textContent = raw.trim() ? `${plural(list.length, "matching test")}` : `All ${list.length} tests`;
    $("tres").innerHTML = list.slice(0, S.lookupLimit).map((t) => `<button class="row ${t.key === S.lookupKey ? "on" : ""}" data-look="${esc(t.key)}"><span><span class="rn">${esc(t.name)}</span><span class="rm"> · ${plural(t.params.length, "parameter")} · TAT ${esc(tatText(t))}${t.pkgCount ? ` · in ${plural(t.pkgCount, "package")}` : ""}</span></span><span class="rp">${rupee(t.price)}</span></button>`).join("") +
      (list.length > S.lookupLimit ? `<button class="more" data-lmore>Show more (${list.length - S.lookupLimit} left)</button>` : "");
    const t = S.tests.get(S.lookupKey);
    if (!t) {
      $("tdetail").innerHTML = `<p class="eyebrow">Test details</p><h3>Search a test to see its parameters</h3><p>Try a short name like TFT, CBC or LFT, or a parameter like Ferritin.</p>`;
      return;
    }
    const off = t.mrp && t.price && t.mrp > t.price ? Math.round((1 - t.price / t.mrp) * 100) : 0;
    $("tdetail").innerHTML = `<p class="eyebrow">Test details</p>
      <h3>${esc(t.name)}</h3>
      ${t.alias.length ? `<p class="alias">Also called ${esc(t.alias.join(", "))}</p>` : ""}
      <div class="plan-total">${rupee(t.price)}${off ? ` <span class="mrp" style="font-size:14px;color:var(--muted);text-decoration:line-through;font-weight:500">${rupee(t.mrp)}</span>` : ""}</div>
      <div class="tags">${tatTag(t)}<span class="tag params">${plural(t.params.length, "parameter")}</span><span class="tag">${t.fasting ? "Fasting needed" : "No fasting"}</span>${t.samples?.length ? `<span class="tag">${esc(t.samples.join(", "))}</span>` : ""}</div>
      ${t.params.length ? `<ul class="params" style="margin:12px 0">${t.params.map((pr) => `<li>${esc(pr)}</li>`).join("")}</ul>` : ""}
      <p>${t.pkgCount ? `Included in ${plural(t.pkgCount, "package")}.` : "Not included in any package. Book it as an individual test."}</p>
      <div class="actions"><button class="btn" data-find="${esc(t.key)}">${t.pkgCount ? "Find packages with this test" : "Plan with this test"}</button>${cartBtn("t", t.key)}</div>`;
  }

  // ---------- BROWSE ----------
  function renderBrowse() {
    const q = norm($("bq").value);
    const words = q.split(" ").filter(Boolean);
    let g = GROUPS[0]; // category buttons removed at Delphine's request
    // Typing "men" or "women" picks that group.
    const gw = words.find((w) => /^(men|mens|male|man)$/.test(w) || /^(women|womens|female|woman|ladies)$/.test(w));
    let textWords = words;
    if (gw) { g = GROUPS.find((x) => x.k === (/^(men|mens|male|man)$/.test(gw) ? "men" : "women")); textWords = words.filter((w) => w !== gw && !/^(package|packages|checkup|health)$/.test(w)); }
    if ($("groups")) $("groups").innerHTML = GROUPS.map((x) => {
      const n = S.packages.filter(x.f).length;
      return n || x.k === "all" ? `<button data-group="${x.k}" aria-pressed="${x.k === g.k}">${esc(x.l)} <span>${n}</span></button>` : "";
    }).join("");
    let list = S.packages.filter((p) => g.f(p) && textWords.every((w) => norm(p.name).includes(w) || (SYNONYMS[w] || []).some((x) => norm(p.name).includes(x))));
    const sort = $("bsort").value;
    const price = (p) => p.price ?? 1e12;
    list.sort((a, b) => sort === "price-desc" ? price(b) - price(a) : sort === "tat" ? (tatH(a) ?? 1e9) - (tatH(b) ?? 1e9) || price(a) - price(b) : sort === "params" ? (b.params || 0) - (a.params || 0) : sort === "value" ? perParam(a) - perParam(b) : price(a) - price(b));
    $("btitle").textContent = `${plural(list.length, "package")}${g.k !== "all" ? ` · ${g.l}` : ""}`;
    $("blist").innerHTML = list.map((p) => pkgCard(p, { check: true })).join("") || `<div class="empty">No packages match. Try another word or group.</div>`;
  }

  // ---------- COMPARE ----------
  const pkgById = (id) => S.packages.find((p) => String(p.id) === String(id));
  function toggleCompare(id) {
    id = String(id);
    if (S.compare.includes(id)) S.compare = S.compare.filter((x) => x !== id);
    else if (S.compare.length >= MAX_COMPARE) { toast(`You can compare up to ${MAX_COMPARE} packages. Remove one first.`); return; }
    else S.compare.push(id);
    store.set("po-compare", S.compare);
    render();
  }
  function renderCompare() {
    const ps = S.compare.map(pkgById).filter(Boolean);
    $("cpicked").innerHTML = ps.map((p) => `<span class="chip pkg">${esc(p.name)}<button class="x" data-cmp="${esc(p.id)}" aria-label="Remove">×</button></span>`).join("");
    if (ps.length < 2) {
      $("cbody").innerHTML = `<div class="empty">${ps.length ? "Add one more package to compare." : "No packages picked yet. Search above, or open All Packages and tap “+ Compare”."}</div>`;
      return;
    }
    const minP = Math.min(...ps.map((p) => p.price ?? Infinity));
    const maxPar = Math.max(...ps.map((p) => p.params || 0));
    const hs = ps.map(tatH).filter((h) => h != null), minH = hs.length ? Math.min(...hs) : null;
    const minPer = Math.min(...ps.map(perParam));
    const maxSave = Math.max(...ps.map((p) => (p.mrp && p.price ? p.mrp - p.price : 0)));
    const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.join("")}</tr>`;
    const cell = (v, win) => `<td class="${win ? "win" : ""}">${v}</td>`;

    const allTests = new Map();
    for (const p of ps) for (const t of p.tests) if (!allTests.has(t.key)) allTests.set(t.key, t);
    const testRows = [...allTests.values()].map((t) => ({ t, n: ps.filter((p) => p.testKeys.has(t.key)).length }))
      .sort((a, b) => b.n - a.n || a.t.name.localeCompare(b.t.name))
      .map(({ t }) => row(`${esc(t.name)}<span class="sub">${plural(t.params.length, "parameter")}</span>`, ps.map((p) => {
        const c = coverage(p, { type: "test", key: t.key });
        return c === "full" ? `<td class="yes">✓${p.testKeys.has(t.key) ? "" : "*"}</td>` : c === "part" ? `<td>◐ partial</td>` : `<td class="no">–</td>`;
      })));

    $("cbody").innerHTML = `<div class="cmp-wrap"><div class="cmp-scroll"><table class="cmp">
      <thead><tr><th></th>${ps.map((p) => `<th scope="col">${esc(p.name)}<button class="x" data-cmp="${esc(p.id)}" aria-label="Remove">×</button></th>`).join("")}</tr></thead>
      <tbody>
        ${row("Price", ps.map((p) => cell(`<b>${rupee(p.price)}</b>`, p.price === minP)))}
        ${row("MRP", ps.map((p) => cell(rupee(p.mrp))))}
        ${row("You save", ps.map((p) => cell(p.mrp && p.price && p.mrp > p.price ? `${rupee(p.mrp - p.price)} (${discount(p)}%)` : "–", maxSave > 0 && p.mrp - p.price === maxSave)))}
        ${row("TAT", ps.map((p) => cell(esc(tatText(p)), minH != null && tatH(p) === minH)))}
        ${row("Tests", ps.map((p) => cell(p.tests.length)))}
        ${row("Parameters", ps.map((p) => cell(p.params || "–", p.params === maxPar)))}
        ${row("Price per parameter", ps.map((p) => cell(rupee(perParam(p)), perParam(p) === minPer && minPer !== Infinity)))}
        ${row("Fasting", ps.map((p) => cell(p.fasting ? "Needed" : "Not needed")))}
        ${S.selected.length ? row("Your finder tests", ps.map((p) => { const f = S.selected.filter((s) => coverage(p, s) === "full").length; return cell(`${f} of ${S.selected.length}`, f === S.selected.length); })) : ""}
        <tr class="group"><th colspan="${ps.length + 1}">Tests included</th></tr>
        ${testRows.join("")}
      </tbody></table></div></div>

      <p class="hint">Green marks the best value in each row. ✓* means every parameter of that test is included through other tests.</p>`;
  }

  // ---------- CART ----------
  const inCart = (k, id) => S.cart.some((c) => c.k === k && String(c.id) === String(id));
  function cartBtn(k, id) {
    const on = inCart(k, id);
    return `<button class="btn cart ${on ? "on" : ""}" data-cart="${k}:${esc(id)}">${on ? "✓ In cart" : "+ Add to cart"}</button>`;
  }
  function toggleCart(k, id) {
    if (inCart(k, id)) S.cart = S.cart.filter((c) => !(c.k === k && String(c.id) === String(id)));
    else { S.cart.push({ k, id: String(id) }); toast(`Added to ${ptName()}'s cart · ${plural(S.cart.length, "item")}`); }
    render();
  }
  // Resolve cart entries to items with their tests and parameters.
  function cartItems() {
    return S.cart.map((c) => {
      if (c.k === "p") {
        const p = pkgById(c.id);
        return p && { c, kind: "Package", name: p.name, price: p.price, mrp: p.mrp, h: tatH(p), tests: p.tests, obj: p };
      }
      const t = S.tests.get(c.id);
      return t && { c, kind: "Individual test", name: t.name, price: t.price, mrp: t.mrp && t.mrp > t.price ? t.mrp : t.price, h: tatH(t), tests: [t], obj: t };
    }).filter(Boolean);
  }
  function renderCart() {
    const items = cartItems();
    $("cartItems").innerHTML = items.length
      ? `<h2 class="sec">${plural(items.length, "item")} in ${esc(ptName())}'s cart</h2><div class="list">${items.map((it, i) => `
        <article class="card cart-item">
          <div class="card-top">
            <div>
              <div class="badges"><span class="badge ${it.c.k === "p" ? "" : "single"}">${it.kind}</span></div>
              <h3>${esc(it.name)}</h3>
              <div class="tags">${tatTag(it.obj)}<span class="tag tests">${plural(it.tests.length, "test")}</span><span class="tag params">${plural(it.c.k === "p" ? it.obj.params || 0 : it.obj.params.length, "parameter")}</span></div>
            </div>
            <div class="price"><span class="now">${rupee(it.price)}</span>${it.mrp && it.mrp > it.price ? `<span class="mrp">${rupee(it.mrp)}</span>` : ""}</div>
          </div>
          <div class="actions"><button class="btn ghost" data-cart="${it.c.k}:${esc(it.c.id)}">Remove</button></div>
        </article>`).join("")}</div>`
      : `<div class="empty">${esc(ptName())}'s cart is empty. Search above, or tap “+ Add to cart” on any package or test.</div>`;

    // Overlaps: tests in more than one item, then parameters repeated across different tests.
    const byTest = new Map();
    items.forEach((it, i) => it.tests.forEach((t) => {
      if (!byTest.has(t.key)) byTest.set(t.key, { t, at: new Set() });
      byTest.get(t.key).at.add(i);
    }));
    const dupTests = [...byTest.values()].filter((x) => x.at.size > 1);
    const dupTestParams = new Set(dupTests.flatMap((x) => x.t.params.map(norm)));
    const byParam = new Map();
    items.forEach((it, i) => it.tests.forEach((t) => t.params.forEach((pr) => {
      const n = norm(pr);
      if (dupTestParams.has(n)) return;
      if (!byParam.has(n)) byParam.set(n, { name: pr, at: new Set() });
      byParam.get(n).at.add(i);
    })));
    const dupParams = [...byParam.values()].filter((x) => x.at.size > 1);
    const dupValue = dupTests.reduce((a, x) => a + (soloCost({ type: "test", key: x.t.key }) || 0) * (x.at.size - 1), 0);

    // Individual tests already fully covered by a package in the cart.
    const removable = items.filter((it) => it.c.k === "t").map((it) => {
      let by = items.find((o) => o.c.k === "p" && coverage(o.obj, { type: "test", key: it.c.id }) === "full");
      if (!by) {
        // Or every parameter of this test is already measured by another item (e.g. TSH inside TFT).
        const mine = it.obj.params.map(norm);
        const paramsOf = (o) => new Set(o.tests.flatMap((t) => t.params.map(norm)));
        by = mine.length && items.find((o, j) => {
          if (o === it) return false;
          const ps = paramsOf(o);
          if (!mine.every((n) => ps.has(n))) return false;
          return ps.size > mine.length || j < items.indexOf(it); // identical tests: keep the first one
        });
      }
      return by && { it, by };
    }).filter(Boolean);

    const names = (set) => [...set].map((i) => `<b>${esc(items[i].name)}</b>`).join(" and ");
    $("cartOverlap").innerHTML = items.length < 2 ? "" : `<h2 class="sec">Overlapping tests</h2>` + (dupTests.length || dupParams.length || removable.length ? `
      <div class="overlap">
        ${removable.length ? `<div class="alarm" role="alert"><p class="alarm-h">⚠️ Overlapping tests</p>${removable.map((r) => `<p><b>${esc(r.it.name)}</b> is already included in <b>${esc(r.by.name)}</b>. Remove it to save ${rupee(r.it.price)}. <button class="linkbtn" data-cart="t:${esc(r.it.c.id)}">Remove</button></p>`).join("")}</div>` : ""}
        ${dupTests.length ? `<p class="ov-h">${plural(dupTests.length, "test")} appear${dupTests.length === 1 ? "s" : ""} more than once</p><ul class="ov-list">${dupTests.map((x) => `<li><span class="ov-name">${esc(x.t.name)}</span><span class="ov-in">in ${names(x.at)}</span></li>`).join("")}</ul>` : ""}
        ${dupParams.length ? `<details class="ov-more"><summary>${plural(dupParams.length, "parameter")} repeated across different tests</summary><ul class="ov-list">${dupParams.map((x) => `<li><span class="ov-name">${esc(x.name)}</span><span class="ov-in">in ${names(x.at)}</span></li>`).join("")}</ul></details>` : ""}
      </div>` : `<div class="empty ok">✓ No overlap. Every test in your cart appears only once.</div>`);

    // Calculator panel.
    const total = items.reduce((a, it) => a + (it.price || 0), 0);
    const mrp = items.reduce((a, it) => a + (it.mrp || it.price || 0), 0);
    const hs = items.map((it) => it.h).filter((h) => h != null);
    // Is there one package that covers everything in the cart for less?
    const need = new Map();
    items.forEach((it) => it.tests.forEach((t) => need.set(t.key, t)));
    const better = items.length > 1 ? S.packages.filter((p) => !isKids(p) && p.price != null && p.price < total && [...need.keys()].every((k) => coverage(p, { type: "test", key: k }) === "full")).sort((a, b) => a.price - b.price)[0] : null;
    // Package suggestions: packages that cover the most of the cart, priced with add-on tests for the rest.
    const needKeys = [...need.keys()];
    const sugg = items.length ? S.packages.filter((p) => !isKids(p) && p.price != null && !S.cart.some((c) => c.k === "p" && String(c.id) === String(p.id))).map((p) => {
      const covered = needKeys.filter((k) => coverage(p, { type: "test", key: k }) === "full");
      if (!covered.length) return null;
      const missing = needKeys.filter((k) => !covered.includes(k));
      const addOn = missing.reduce((a, k) => a + (soloCost({ type: "test", key: k }) ?? 1e9), 0);
      return { p, covered, missing, planTotal: p.price + addOn, extra: Math.max(0, p.tests.length - covered.length) };
    }).filter((x) => x && x.planTotal < 1e8).sort((a, b) => a.missing.length - b.missing.length || a.planTotal - b.planTotal).slice(0, 4).sort((a, b) => a.planTotal - b.planTotal) : [];
    $("cartSugg").innerHTML = !sugg.length ? "" : `<h2 class="sec">Suggested packages</h2><div class="list">${sugg.map((x) => {
      const diff = x.planTotal - total;
      return `<article class="card sugg-card">
        <div class="card-top">
          <div>
            <h3>${esc(x.p.name)}</h3>
            <div class="tags"><span class="tag tests">Covers ${x.covered.length} of ${needKeys.length} tests</span>${x.extra ? `<span class="tag params">+ ${plural(x.extra, "extra test")}</span>` : ""}${tatTag(x.p)}</div>
            ${x.missing.length ? `<p class="sugg-note">Add individually: ${x.missing.map((k) => esc(S.tests.get(k)?.name || k)).join(", ")}</p>` : `<p class="sugg-note">Covers everything in your cart.</p>`}
          </div>
          <div class="price"><span class="now">${rupee(x.planTotal)}</span><span class="sugg-diff ${diff < 0 ? "good" : ""}">${diff < 0 ? `Save ${rupee(-diff)}` : diff === 0 ? "Same price" : `${rupee(diff)} more`}</span></div>
        </div>
        <div class="actions"><button class="btn ${diff <= 0 ? "" : "ghost"}" data-cartplan="${esc(x.p.id)}">Use this package</button><button class="linkbtn" data-jump="${esc(x.p.id)}">View package</button></div>
      </article>`;
    }).join("")}</div>`;
    $("cartTotal").innerHTML = `<p class="eyebrow">${esc(ptName())} · cart total</p>
      <div class="plan-total">${rupee(total)}</div>
      ${mrp > total ? `<span class="save">You save ${rupee(mrp - total)} on MRP ${rupee(mrp)}</span>` : ""}
      <ul class="plan-lines cart-lines">${items.map((it) => `<li><span>${esc(it.name)}</span><b>${rupee(it.price)}</b><button class="del" data-cart="${it.c.k}:${esc(it.c.id)}" title="Remove ${esc(it.name)}" aria-label="Remove ${esc(it.name)}">🗑</button></li>`).join("") || `<li><span>No items yet</span><b>₹0</b></li>`}
        ${items.length ? `<li><span>Unique tests</span><b>${need.size}</b></li><li><span>Report time</span><b>${esc(hLabel(hs.length ? Math.max(...hs) : null) || "–")}</b></li>` : ""}</ul>
      ${removable.length ? `<p class="plan-note">💡 Remove ${removable.map((r) => `<b>${esc(r.it.name)}</b>`).join(", ")} to save ${rupee(removable.reduce((a, r) => a + (r.it.price || 0), 0))}. ${removable.length === 1 ? "It is" : "They are"} already covered by other items in your cart.</p>` : ""}
      ${dupTests.length ? `<p class="plan-note">⚠️ ${plural(dupTests.length, "test")} counted more than once (about ${rupee(dupValue)} at individual prices).</p>` : ""}
      ${items.length ? `<div class="actions"><button class="linkbtn" data-cartclear>Empty cart</button></div>` : ""}`;
  }

  // ---------- patients (three chats at once) ----------
  const phoneKey = (v) => String(v || "").replace(/\D/g, "").slice(-10);
  const ptName = (i = S.active) => `Patient ${i + 1}`;
  const cityName = (code) => CITIES.find((c) => c.code === code)?.name || code;

  // What the reply is about: the cart if it has anything, otherwise the Smart Plan best plan.
  function replyItems() {
    const pkgItem = (p) => ({ name: p.name, kind: "p", price: p.price, mrp: p.mrp && p.mrp > p.price ? p.mrp : p.price, params: p.params || 0, obj: p });
    const testItem = (t) => ({ name: t.name, kind: "t", price: t.price, mrp: t.mrp && t.mrp > t.price ? t.mrp : t.price, params: t.params.length, obj: t });
    const cart = cartItems();
    if (cart.length) return { src: "cart", items: cart.map((it) => (it.c.k === "p" ? pkgItem(it.obj) : testItem(it.obj))) };
    const chosen = chosenPlan();
    if (chosen) return { src: "plan", items: [pkgItem(chosen.p), ...chosen.extra.map((l) => l.t).filter((t) => t && t.price != null).map(testItem)] };
    if (!S.selected.length) return { src: "", items: [] };
    let pool = S.packages.filter(genderOk);
    if (S.onlyPkg) pool = pool.filter((p) => String(p.id) === String(S.onlyPkg));
    const plans = pool.filter((p) => !isKids(p) || String(p.id) === String(S.onlyPkg)).map(planFor).filter(Boolean).sort((a, b) => a.total - b.total || (a.h ?? 1e9) - (b.h ?? 1e9));
    const solo = soloPlan(), best = plans[0];
    const tests = (list) => list.map(soloTest).filter(Boolean).map(testItem);
    const items = best && (!solo || best.total <= solo.total) ? [pkgItem(best.p), ...tests(best.missing)] : solo ? tests(S.selected) : [];
    return { src: "plan", items };
  }
  function replyText(items) {
    if (!items.length) return "";
    const total = items.reduce((a, it) => a + (it.price || 0), 0);
    const mrp = items.reduce((a, it) => a + (it.mrp || it.price || 0), 0);
    const lines = items.map((it, i) => {
      const tat = tatText(it.obj);
      const meta = [plural(it.params, "parameter"), tat !== "Not listed" ? `Report in ${tat}` : "", it.obj.fasting ? "Fasting needed" : "No fasting"].filter(Boolean).join(" | ");
      return `${i + 1}. ${it.name}${it.kind === "t" ? " (individual test)" : ""}: ${rupee(it.price)}${it.mrp > it.price ? ` (MRP ${rupee(it.mrp)})` : ""}\n   ${meta}`;
    });
    const out = [`Here are the details for you (${cityName(S.city)}):`, "", ...lines];
    if (items.length > 1) out.push("", `Total: ${rupee(total)}${mrp > total ? ` (you save ${rupee(mrp - total)})` : ""}`);
    out.push("", "Would you like me to book this for you?");
    return out.join("\n");
  }
  function refreshActiveReply() {
    const s = S.slots[S.active];
    if (S.dataCity !== S.city || (!S.packages.length && !S.tests.size)) return;
    const { src, items } = replyItems();
    s.reply = replyText(items);
    s.n = items.length;
    s.total = items.reduce((a, it) => a + (it.price || 0), 0);
    s.src = src;
  }
  function saveSlots() {
    const s = S.slots[S.active];
    s.cart = S.cart; s.selected = S.selected; s.onlyPkg = S.onlyPkg; s.city = S.city;
    for (const x of S.slots) {
      const sig = JSON.stringify([x.phone, x.cart, x.selected, x.onlyPkg]);
      if (sig !== x.sig) { x.sig = sig; x.at = Date.now(); }
    }
    store.set("po-slots", S.slots);
    store.set("po-active", S.active);
  }
  function afterRender() {
    refreshActiveReply();
    saveSlots();
    updatePatients();
  }
  function buildPatients() {
    $("patients").innerHTML = S.slots.map((_, i) => `
      <div class="pt" data-slot="${i}" title="Alt+${i + 1} switches to ${ptName(i)}">
        <span class="pt-name">${ptName(i)}</span>
        <input class="pt-phone" data-phone="${i}" type="tel" inputmode="tel" autocomplete="off" spellcheck="false" placeholder="Paste contact number" aria-label="${ptName(i)} contact number">
        <div class="pt-sum"></div>
        <div class="pt-act"><button class="btn pt-copy" data-copy="${i}">Copy reply</button><button class="linkbtn" data-slotclear="${i}">Clear</button></div>
      </div>`).join("");
    document.querySelectorAll(".pt-phone").forEach((inp) => {
      const i = +inp.dataset.phone;
      inp.addEventListener("focus", () => useSlot(i));
      inp.addEventListener("input", () => {
        S.slots[i].phone = inp.value.trim();
        const key = phoneKey(inp.value);
        const j = key.length === 10 ? S.slots.findIndex((x, k) => k !== i && phoneKey(x.phone) === key) : -1;
        if (j >= 0) {
          S.slots[i].phone = ""; inp.value = "";
          useSlot(j);
          toast(`This number is already ${ptName(j)}. Switched to it.`);
          return;
        }
        saveSlots();
        if (S.view === "cart") renderCart();
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        ({ finder: $("q"), cart: $("kq"), lookup: $("tq"), browse: $("bq"), compare: $("cq") })[S.view]?.focus();
      });
    });
  }
  function updatePatients() {
    S.slots.forEach((s, i) => {
      const el = document.querySelector(`.pt[data-slot="${i}"]`);
      if (!el) return;
      const on = i === S.active;
      el.classList.toggle("on", on);
      el.setAttribute("aria-current", on ? "true" : "false");
      const inp = el.querySelector(".pt-phone");
      if (document.activeElement !== inp && inp.value !== s.phone) inp.value = s.phone;
      el.querySelector(".pt-sum").innerHTML = s.n
        ? `<b>${rupee(s.total)}</b> · ${s.n} ${s.n === 1 ? "item" : "items"}${s.src === "plan" ? " (Smart Plan)" : ""} · ${esc(cityName(s.city))}`
        : `${on ? "Now showing" : "Empty"} · ${esc(cityName(s.city))}`;
      el.querySelector(".pt-copy").disabled = !s.reply;
    });
  }
  function useSlot(i) {
    if (i === S.active || !S.slots[i]) return;
    saveSlots();
    S.active = i;
    const s = S.slots[i];
    S.cart = s.cart; S.selected = s.selected; S.onlyPkg = s.onlyPkg;
    store.set("po-active", i);
    if (s.city !== S.city) loadCity(s.city); else render();
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }
  async function copySlot(i, btn) {
    if (i === S.active) refreshActiveReply();
    const s = S.slots[i];
    if (!s.reply) { toast(`Nothing to copy for ${ptName(i)} yet. Add a test or package first.`); return; }
    if (await copyText(s.reply)) {
      toast(`${ptName(i)}'s reply copied. Paste it in the chat.`);
      if (btn) { btn.textContent = "✓ Copied"; setTimeout(() => { btn.textContent = "Copy reply"; }, 1500); }
    } else toast("Couldn't copy. Please allow clipboard access and try again.");
  }
  function clearSlot(i) {
    saveSlots();
    const before = JSON.parse(JSON.stringify(S.slots[i]));
    const apply = (slot) => {
      S.slots[i] = slot;
      if (i === S.active) { S.cart = slot.cart; S.selected = slot.selected; S.onlyPkg = slot.onlyPkg; }
      const inp = document.querySelector(`.pt-phone[data-phone="${i}"]`);
      if (inp) inp.value = slot.phone;
      render();
    };
    apply(blankSlot(before.city));
    toast(`${ptName(i)} cleared.`, { label: "Undo", fn: () => apply(before) });
  }
  document.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const n = { Digit1: 0, Digit2: 1, Digit3: 2 }[e.code];
    if (n != null) { e.preventDefault(); useSlot(n); }
  });

  // ---------- copy one package / test in the agents' format ----------
  // Placeholders: {name} {params} {tests} {tat} {price} {amount} {mrp} {save} {fasting} {city} {testlist}
  // Lines whose placeholders are all empty are dropped.
  // Delphine's agent format (Dec 2026).
  const COPY_FORMAT = [
    "{name}",
    "Tests included",
    "{testlist}",
    "",
    "Reports Within {tat}",
    "₹ {amount}",
  ].join("\n");
  function detailsText(obj, isPkg) {
    const price = obj.price, mrp = obj.mrp && obj.mrp > price ? obj.mrp : null;
    const tat = tatText(obj);
    const v = {
      name: obj.name,
      params: String(isPkg ? obj.params || 0 : obj.params.length),
      tests: String(isPkg ? obj.tests.length : 1),
      tat: tat === "Not listed" ? "" : tat,
      price: rupee(price),
      amount: price == null ? "" : Math.round(price).toLocaleString("en-IN"),
      mrp: mrp ? rupee(mrp) : "",
      save: mrp ? rupee(mrp - price) : "",
      fasting: obj.fasting ? "Required" : "Not required",
      city: cityName(S.city),
      testlist: (isPkg ? obj.tests : [obj]).map((t) => "• " + t.name).join("\n"),
    };
    const PH = /\{(\w+)\}/g;
    return COPY_FORMAT.split("\n").map((line) => {
      // Drop a bracketed bit whose value is empty, e.g. " (MRP {mrp})" when there's no MRP.
      line = line.replace(/\s*\([^()]*\)/g, (m) => ([...m.matchAll(PH)].some((x) => !v[x[1]]) ? "" : m));
      // Drop the whole line if a value it needs is still empty.
      if ([...line.matchAll(PH)].some((x) => !v[x[1]])) return null;
      return line.replace(PH, (_, k) => v[k]);
    }).filter((x) => x != null).join("\n");
  }
  async function copyDetails(ref, btn) {
    const [k, ...rest] = ref.split(":"); const id = rest.join(":");
    const obj = k === "p" ? pkgById(id) : S.tests.get(id);
    if (!obj) return;
    if (await copyText(detailsText(obj, k === "p"))) {
      toast(`Copied ${obj.name}. Paste it in the chat.`);
      if (btn) { btn.textContent = "✓ Copied"; setTimeout(() => { btn.textContent = "Copy details"; }, 1500); }
    } else toast("Couldn't copy. Please allow clipboard access and try again.");
  }

  // ---------- tray & toast ----------
  function renderTray() {
    const cn = cartItems().length;
    $("cartN").hidden = !cn;
    $("cartN").textContent = cn;
    const n = S.compare.filter((id) => pkgById(id)).length;
    $("cmpN").hidden = !n;
    $("cmpN").textContent = n;
    const show = n > 0 && S.view !== "compare";
    $("tray").hidden = !show;
    document.body.classList.toggle("has-tray", show);
    if (show) $("tray").innerHTML = `<span>${plural(n, "package")} picked</span><button class="linkbtn" data-cmpclear>Clear</button><a class="btn" href="#compare">${n < 2 ? "Pick one more" : "Compare now"}</a>`;
  }
  function toast(msg, action) {
    document.querySelectorAll(".toast").forEach((x) => x.remove());
    const d = document.createElement("div");
    d.className = "tray toast";
    d.style.bottom = "84px";
    d.setAttribute("role", "status");
    const span = document.createElement("span");
    span.textContent = msg;
    d.appendChild(span);
    if (action) {
      const b = document.createElement("button");
      b.className = "linkbtn";
      b.textContent = action.label;
      b.addEventListener("click", () => { d.remove(); action.fn(); });
      d.appendChild(b);
    }
    document.body.appendChild(d);
    setTimeout(() => d.remove(), action ? 6000 : 2600);
  }

  // ---------- routing ----------
  const VIEWS = ["finder", "lookup", "browse", "compare", "cart"];
  function go(view) {
    if (location.hash.slice(1).split("?")[0] !== view) location.hash = view;
    else render();
  }
  function readHash() {
    const [v] = location.hash.slice(1).split("?");
    S.view = VIEWS.includes(v) ? v : "finder";
  }
  function render() {
    for (const v of VIEWS) $("view-" + v).hidden = v !== S.view;
    document.querySelectorAll("[data-tab]").forEach((a) => a.setAttribute("aria-selected", a.dataset.tab === S.view));
    $("status").textContent = "";
    if (!S.packages.length && !S.tests.size) { renderTray(); afterRender(); return; }
    if (S.view === "finder") renderFinder();
    else if (S.view === "lookup") renderLookup();
    else if (S.view === "browse") renderBrowse();
    else if (S.view === "compare") renderCompare();
    else renderCart();
    renderTray();
    afterRender();
    // Common-tests shortcuts removed at Delphine's request.
  }
  function renderQuick() {
    const btns = COMMON.map((c) => { const t = searchTests(c, 1)[0]; return t ? `<button data-quick="${esc(t.key)}">${esc(c)}</button>` : ""; }).join("");
    $("quick").innerHTML = btns;
    $("tquick").innerHTML = btns;
  }

  // ---------- loading ----------
  const getJson = (url, ms) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    return fetch(url, { signal: ctl.signal, cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(() => clearTimeout(timer));
  };
  const fmt = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  const cityCache = new Map();
  function loadCity(code) {
    const token = ++loadToken;
    S.city = code;
    store.set("po-city", code);
    $("city").value = code;
    $("updated").textContent = "Loading data…";
    const done = (data, label) => {
      if (token !== loadToken) return;
      cityCache.set(code, { data, label });
      build(data);
      S.dataCity = code;
      // Keep finder tests when switching city, where they exist.
      S.selected = S.selected.filter((s) => (s.type === "test" ? S.tests.has(s.key) : S.params.has(s.key)));
      if (S.onlyPkg && !pkgById(S.onlyPkg)) S.onlyPkg = null;
      $("updated").textContent = `${label} · ${plural(S.packages.length, "package")} · ${plural(S.tests.size, "test")}`;
      render();
    };
    // Already loaded this city for another patient: switch instantly.
    if (cityCache.has(code)) { const c = cityCache.get(code); done(c.data, c.label); return; }
    // Show the daily snapshot straight away, then swap in live prices if the API answers.
    let shown = false, liveDone = false;
    getJson(`data/packages-${code}.json`, 15000)
      .then((d) => { if (!liveDone) { shown = true; done(d, `Snapshot from ${d.updatedAt ? fmt(d.updatedAt) : "the last refresh"}`); } })
      .catch(() => {});
    getJson(`${API}?query=a&city_code=${encodeURIComponent(code)}&limit=1000`, 12000)
      .then((json) => { const d = fromLive(json); if (!d.packages.length) throw new Error("empty"); liveDone = true; S.live = true; done(d, `Live data, ${fmt(Date.now())}`); })
      .catch(() => {
        if (token !== loadToken) return;
        S.live = false;
        if (shown) return;
        return getJson(`data/packages-${code}.json`, 15000)
          .then((d) => done(d, `Snapshot from ${d.updatedAt ? fmt(d.updatedAt) : "the last refresh"}`))
          .catch((e) => { if (token === loadToken) { build({}); $("updated").textContent = "No data for this city"; $("status").textContent = "Could not load package data (" + e.message + "). Please refresh the page."; render(); } });
      });
  }

  // ---------- events ----------
  attachSuggest($("q"), $("sugg"), (raw) => {
    const chosen = new Set(S.selected.map((s) => s.type + s.key));
    const items = searchTests(raw, 14).filter((t) => !chosen.has("test" + t.key))
      .map((t) => ({ kind: "Test", key: t.key, name: t.name, meta: t.pkgCount ? `in ${plural(t.pkgCount, "package")}` : `individual · ${rupee(t.price)}` }));
    const q = norm(raw);
    if (q.length >= 2) for (const [k, pe] of S.params) {
      if (items.length >= 18) break;
      if (!chosen.has("param" + k) && score(pe.name, q, q.split(" ")) >= 60 && !items.some((i) => norm(i.name) === k)) items.push({ kind: "Parameter", key: k, name: pe.name, meta: `in ${plural(pe.testKeys.size, "test")}` });
    }
    for (const p of searchPackages(raw, 5)) items.push({ kind: "Package", key: String(p.id), name: p.name, meta: rupee(p.price) });
    return items;
  }, (it) => {
    if (it.kind === "Package") { S.onlyPkg = it.key; S.open.add(it.key); go("finder"); return; }
    addSelection({ type: it.kind === "Parameter" ? "param" : "test", key: it.key, name: it.name });
  });
  attachSuggest($("cq"), $("csugg"), (raw) => searchPackages(raw, 12).map((p) => ({ kind: "Package", key: String(p.id), name: p.name, meta: `${rupee(p.price)} · ${plural(p.params || 0, "parameter")}${S.compare.includes(String(p.id)) ? " · added" : ""}` })),
    (it) => { if (!S.compare.includes(it.key)) toggleCompare(it.key); });

  attachSuggest($("kq"), $("ksugg"), (raw) => [
    ...searchTests(raw, 10).map((t) => ({ kind: "Test", key: "t:" + t.key, name: t.name, meta: `${rupee(t.price)}${inCart("t", t.key) ? " · in cart" : ""}` })),
    ...searchPackages(raw, 8).map((p) => ({ kind: "Package", key: "p:" + p.id, name: p.name, meta: `${rupee(p.price)}${inCart("p", p.id) ? " · in cart" : ""}` })),
  ], (it) => { const [k, ...rest] = it.key.split(":"); const id = rest.join(":"); if (!inCart(k, id)) toggleCart(k, id); });
  $("tq").addEventListener("input", () => { S.lookupKey = null; S.lookupLimit = 60; renderLookup(); });
  $("bq").addEventListener("input", renderBrowse);
  ["sort", "gender", "partial"].forEach((id) => $(id).addEventListener("change", render));
  $("bsort").addEventListener("change", renderBrowse);
  $("city").addEventListener("change", () => loadCity($("city").value));
  window.addEventListener("hashchange", () => { readHash(); render(); window.scrollTo({ top: 0 }); });

  document.addEventListener("click", (e) => {
    const t = e.target;
    const on = (sel) => t.closest(sel);
    let el;
    if ((el = on("[data-copypkg]"))) copyDetails(el.dataset.copypkg, el);
    else if ((el = on("[data-copy]"))) copySlot(+el.dataset.copy, el);
    else if ((el = on("[data-slotclear]"))) clearSlot(+el.dataset.slotclear);
    else if ((el = on(".pt")) && !on("input")) useSlot(+el.dataset.slot);
    else if ((el = on("[data-rm]"))) { S.selected.splice(+el.dataset.rm, 1); render(); }
    else if (on("[data-clear]")) { S.selected = []; render(); }
    else if (on("[data-unonly]")) { S.onlyPkg = null; render(); }
    else if ((el = on("[data-quick]"))) {
      const tt = S.tests.get(el.dataset.quick);
      if (S.view === "lookup") { S.lookupKey = tt.key; $("tq").value = ""; renderLookup(); }
      else addSelection({ type: "test", key: tt.key, name: tt.name });
    }
    else if ((el = on("[data-cmp]"))) toggleCompare(el.dataset.cmp);
    else if ((el = on("[data-cart]"))) { const [k, ...rest] = el.dataset.cart.split(":"); toggleCart(k, rest.join(":")); }
    else if (on("[data-cartclear]")) { S.cart = []; render(); }
    else if ((el = on("[data-cartplan]"))) {
      const p = pkgById(el.dataset.cartplan);
      if (p) {
        const keys = new Set(); cartItems().forEach((it) => it.tests.forEach((t) => keys.add(t.key)));
        const missing = [...keys].filter((k) => coverage(p, { type: "test", key: k }) !== "full");
        S.cart = [{ k: "p", id: String(p.id) }, ...missing.map((k) => ({ k: "t", id: k }))];
        toast(`Cart updated: ${p.name}${missing.length ? ` + ${plural(missing.length, "test")}` : ""}`); render();
      }
    }
    else if ((el = on("[data-cartswap]"))) { S.cart = [{ k: "p", id: el.dataset.cartswap }]; toast("Cart replaced with one package"); render(); }
    else if (on("[data-cmpclear]")) { S.compare = []; store.set("po-compare", []); render(); }
    else if ((el = on("[data-open]"))) { const id = el.dataset.open; S.open.has(id) ? S.open.delete(id) : S.open.add(id); render(); }
    else if ((el = on("[data-check]"))) { S.onlyPkg = el.dataset.check; S.open.add(el.dataset.check); go("finder"); }
    else if ((el = on("[data-group]"))) { S.group = el.dataset.group; store.set("po-group", S.group); $("bq").value = ""; renderBrowse(); }
    else if ((el = on("[data-look]"))) { S.lookupKey = el.dataset.look; renderLookup(); if (innerWidth < 820) $("tdetail").scrollIntoView({ behavior: "smooth" }); }
    else if (on("[data-lmore]")) { S.lookupLimit += 100; renderLookup(); }
    else if ((el = on("[data-useplan]"))) {
      const p = pkgById(el.dataset.useplan), plan = p && planFor(p);
      if (plan) {
        const add = [{ k: "p", id: String(p.id) }, ...plan.missing.map(soloTest).filter(Boolean).map((t) => ({ k: "t", id: t.key }))];
        for (const c of add) if (!inCart(c.k, c.id)) S.cart.push(c);
        toast(`Added ${p.name}${plan.missing.length ? ` + ${plural(plan.missing.length, "test")}` : ""} to ${ptName()}'s cart`);
        render();
      }
    }
    else if ((el = on("[data-addsel]"))) { const tt = S.tests.get(el.dataset.addsel); if (tt) addSelection({ type: "test", key: tt.key, name: tt.name }); }
    else if ((el = on("[data-find]"))) { const tt = S.tests.get(el.dataset.find); addSelection({ type: "test", key: tt.key, name: tt.name }); }
    else if ((el = on("[data-jump]"))) {
      const id = el.dataset.jump; S.open.add(id); renderFinder();
      document.getElementById("pkg-" + id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  // ---------- start ----------
  readHash();
  buildPatients();
  render();
  loadCity(S.slots[S.active].city);
})();
