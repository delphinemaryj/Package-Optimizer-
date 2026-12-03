(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const els = {
    q: $("q"), suggest: $("suggest"), chips: $("chips"), results: $("results"),
    status: $("status"), toolbar: $("toolbar"), count: $("count"), sort: $("sort"),
    summary: $("summary"), updated: $("updated"),
  };

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rupee = (n) => (n == null || isNaN(n) ? "" : "₹" + Math.round(n).toLocaleString("en-IN"));

  let packages = [];
  const tests = new Map();   // key -> { key, name, alias[], params[], price, pkgCount }
  const params = new Map();  // normParam -> { name, testKeys:Set }
  let selected = [];         // [{ type:"test"|"param", key, name }]
  let activeIdx = -1;
  let currentSuggestions = [];

  const testKey = (t) => (t.id != null && t.id !== "" ? "id:" + t.id : "n:" + norm(t.name));

  function buildIndex() {
    for (const p of packages) {
      p.testKeys = new Set();
      p.paramSet = new Set();
      for (const t of p.tests) {
        const key = testKey(t);
        t.key = key;
        p.testKeys.add(key);
        let entry = tests.get(key);
        if (!entry) {
          entry = { key, name: t.name, alias: t.alias || [], params: t.params || [], price: t.price, pkgCount: 0 };
          tests.set(key, entry);
        }
        entry.pkgCount++;
        if (t.price != null && (entry.price == null || t.price < entry.price)) entry.price = t.price;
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

  function individualCost(sel) {
    if (sel.type === "test") return tests.get(sel.key)?.price ?? null;
    // Cheapest single test that contains this parameter.
    let best = null;
    for (const k of params.get(sel.key)?.testKeys || []) {
      const pr = tests.get(k)?.price;
      if (pr != null && (best == null || pr < best)) best = pr;
    }
    return best;
  }

  // ---------- search suggestions ----------
  function score(text, q, words) {
    const n = norm(text);
    if (!n) return 0;
    if (n === q) return 100;
    if (n.startsWith(q)) return 80;
    if (n.split(" ").some((w) => w.startsWith(q))) return 60;
    if (words.every((w) => n.includes(w))) return 40;
    return 0;
  }

  function suggestions(raw) {
    const q = norm(raw);
    if (!q) return [];
    const words = q.split(" ");
    const chosen = new Set(selected.map((s) => s.type + s.key));
    const out = [];
    for (const t of tests.values()) {
      const s = Math.max(score(t.name, q, words), ...t.alias.map((a) => score(a, q, words) - 5));
      if (s > 0 && !chosen.has("test" + t.key)) out.push({ type: "test", key: t.key, name: t.name, s: s + Math.min(t.pkgCount, 10) / 10, meta: `${t.pkgCount} package${t.pkgCount === 1 ? "" : "s"}` });
    }
    for (const [k, pe] of params) {
      const s = score(pe.name, q, words);
      // Skip parameters whose name is the same as a test already listed.
      if (s > 0 && !chosen.has("param" + k) && !out.some((o) => norm(o.name) === k)) {
        out.push({ type: "param", key: k, name: pe.name, s: s - 10, meta: `in ${pe.testKeys.size} test${pe.testKeys.size === 1 ? "" : "s"}` });
      }
    }
    return out.sort((a, b) => b.s - a.s || a.name.localeCompare(b.name)).slice(0, 12);
  }

  function highlight(name, raw) {
    const q = raw.trim();
    if (!q) return esc(name);
    const i = name.toLowerCase().indexOf(q.toLowerCase());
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
    update();
    els.q.focus();
  }

  // ---------- rendering ----------
  function renderChips() {
    els.chips.innerHTML = selected.map((s, i) =>
      `<span class="chip ${s.type === "param" ? "param" : ""}">${esc(s.name)}<button class="x" data-rm="${i}" aria-label="Remove ${esc(s.name)}">×</button></span>`
    ).join("") + (selected.length > 1 ? `<button class="clear" data-clear>Clear all</button>` : "");
  }

  function discount(p) {
    return p.mrp && p.price && p.mrp > p.price ? Math.round((1 - p.price / p.mrp) * 100) : 0;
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
    if (selected.length > 1) badges.push(full ? `<span class="badge cover">Covers all ${selected.length}</span>` : `<span class="badge partial">Covers ${covered} of ${selected.length}</span>`);
    if (p.gender && !/both|all/i.test(p.gender)) badges.push(`<span class="badge">${esc(p.gender)}</span>`);

    const facts = [
      `${p.tests.length} test${p.tests.length === 1 ? "" : "s"}`,
      p.params ? `${p.params} parameter${p.params === 1 ? "" : "s"}` : "",
      p.fasting ? "Fasting required" : "No fasting",
      p.tat ? `Reports in ${esc(p.tat)}` : "",
      p.samples?.length ? esc(p.samples.join(", ")) : "",
    ].filter(Boolean).map((f) => `<span>${f}</span>`).join("");

    const testsHtml = p.tests.map((t) => {
      const isHit = hitTestKeys.has(t.key);
      return `<div class="test ${isHit ? "hit" : ""}"><div class="test-head"><span class="tn">${esc(t.name)}</span><span class="tp">${t.params.length} param${t.params.length === 1 ? "" : "s"}${t.price ? " · " + rupee(t.price) + " alone" : ""}</span></div>${t.params.length ? `<ul class="params">${t.params.map((pr) => `<li class="${isHit || hitParams.has(norm(pr)) ? "hit" : ""}">${esc(pr)}</li>`).join("")}</ul>` : ""}</div>`;
    }).join("");

    return `<article class="card ${ctx.bestId === p.id ? "best" : ""}" data-id="${esc(p.id)}">
      <div class="card-head">
        <div>
          ${badges.length ? `<div class="badges">${badges.join("")}</div>` : ""}
          <h3>${esc(p.name)}</h3>
          <div class="facts">${facts}</div>
        </div>
        <div class="price">
          <div class="now">${rupee(p.price)}</div>
          ${off ? `<div><span class="mrp">${rupee(p.mrp)}</span><span class="off">${off}% off</span></div>` : ""}
        </div>
      </div>
      ${selected.length ? `<div class="matched">${hits.map((h) => `<span class="mt ${h.ok ? "" : "miss"}">${h.ok ? "✓" : "✕"} ${esc(h.s.name)}</span>`).join("")}</div>` : ""}
      <button class="toggle" data-toggle aria-expanded="false">View tests and parameters</button>
      <div class="detail">${testsHtml}</div>
    </article>`;
  }

  function render() {
    renderChips();
    let list;
    const ctx = {};
    if (!selected.length) {
      list = packages.map((p) => ({ p, covered: 0 }));
    } else {
      list = packages
        .map((p) => ({ p, covered: selected.filter((s) => covers(p, s)).length }))
        .filter((x) => x.covered > 0);
    }

    // Summary: cheapest package covering everything vs buying tests individually.
    els.summary.hidden = true;
    if (selected.length) {
      const fullMatches = list.filter((x) => x.covered === selected.length).sort((a, b) => (a.p.price ?? 1e12) - (b.p.price ?? 1e12));
      const indiv = selected.map(individualCost);
      const indivTotal = indiv.every((v) => v != null) ? indiv.reduce((a, b) => a + b, 0) : null;
      const best = fullMatches[0]?.p;
      let html = "";
      if (best) {
        ctx.bestId = best.id;
        const extra = best.tests.length - selected.length;
        if (indivTotal != null && indivTotal < best.price) {
          html = `<h2>Booking the test${selected.length > 1 ? "s" : ""} on ${selected.length > 1 ? "their" : "its"} own is cheaper: ${rupee(indivTotal)}</h2><p>The cheapest package with ${selected.length > 1 ? "all of them" : "it"} is <b>${esc(best.name)}</b> at <b>${rupee(best.price)}</b>, which adds ${extra > 0 ? `${extra} more tests` : "more parameters"} for ${rupee(best.price - indivTotal)} extra.</p>`;
        } else {
          html = `<h2>Best option: ${esc(best.name)} at ${rupee(best.price)}</h2><p>${indivTotal != null ? `Booking ${selected.length > 1 ? "these tests" : "this test"} on ${selected.length > 1 ? "their" : "its"} own costs <b>${rupee(indivTotal)}</b>. ` : ""}This package covers ${selected.length > 1 ? "all of them" : "it"}${extra > 0 ? ` plus ${extra} more test${extra === 1 ? "" : "s"}` : ""} and ${best.params || "many"} parameters in total.</p>`;
        }
      } else if (list.length) {
        html = `<h2>No single package covers all ${selected.length} selections</h2><p>The packages below cover some of them.${indivTotal != null ? ` Booking all on their own costs <b>${rupee(indivTotal)}</b>.` : ""}</p>`;
      }
      if (html) { els.summary.innerHTML = html; els.summary.hidden = false; }
    }

    const sort = els.sort.value;
    const price = (x) => x.p.price ?? 1e12;
    list.sort((a, b) => {
      if (sort === "price") return price(a) - price(b);
      if (sort === "params") return (b.p.params || 0) - (a.p.params || 0) || price(a) - price(b);
      if (sort === "value") return discount(b.p) - discount(a.p) || price(a) - price(b);
      return b.covered - a.covered || price(a) - price(b);
    });

    els.toolbar.hidden = false;
    els.count.textContent = selected.length
      ? `${list.length} package${list.length === 1 ? "" : "s"} include${list.length === 1 ? "s" : ""} ${selected.length > 1 ? "your selections" : esc(selected[0].name)}`
      : `All ${list.length} packages`;
    els.results.innerHTML = list.map((x) => cardHtml(x.p, ctx)).join("");
    els.status.textContent = list.length ? "" : "No package includes this. Try another test.";
    saveHash();
  }

  const update = render;

  // ---------- URL state (shareable searches) ----------
  function saveHash() {
    const h = selected.map((s) => (s.type === "param" ? "p:" : "t:") + encodeURIComponent(s.key)).join(",");
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }
  function loadHash() {
    const h = location.hash.slice(1);
    if (!h) return;
    for (const part of h.split(",")) {
      const type = part.startsWith("p:") ? "param" : "test";
      const key = decodeURIComponent(part.slice(2));
      if (type === "test" && tests.has(key)) selected.push({ type, key, name: tests.get(key).name });
      if (type === "param" && params.has(key)) selected.push({ type, key, name: params.get(key).name });
    }
  }

  // ---------- events ----------
  els.q.addEventListener("input", renderSuggest);
  els.q.addEventListener("focus", () => els.q.value && renderSuggest());
  els.q.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); moveActive(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveActive(-1); }
    else if (e.key === "Enter") { e.preventDefault(); if (activeIdx >= 0) pick(activeIdx); }
    else if (e.key === "Escape") els.suggest.hidden = true;
    else if (e.key === "Backspace" && !els.q.value && selected.length) { selected.pop(); update(); }
  });
  els.suggest.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) { e.preventDefault(); pick(+li.dataset.i); }
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#searchBox")) els.suggest.hidden = true;
    const rm = e.target.closest("[data-rm]");
    if (rm) { selected.splice(+rm.dataset.rm, 1); update(); return; }
    if (e.target.closest("[data-clear]")) { selected = []; update(); return; }
    const tg = e.target.closest("[data-toggle]");
    if (tg) {
      const card = tg.closest(".card");
      const open = card.classList.toggle("open");
      tg.setAttribute("aria-expanded", open);
      tg.textContent = open ? "Hide tests and parameters" : "View tests and parameters";
    }
  });
  els.sort.addEventListener("change", render);

  // ---------- load ----------
  // 1) Live: call the Orange Health API straight from the browser.
  // 2) Fallback: the snapshot the GitHub Action saved from the same API (used if
  //    the browser blocks the call, e.g. CORS, or the API is down).
  const API_URL = "https://cerebro.orangehealth.in/api/v3/search/aggregated?query=a&city_code=del&limit=1000";
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  function collect(node, out) {
    if (Array.isArray(node)) { node.forEach((n) => collect(n, out)); return; }
    if (node && typeof node === "object") {
      if (Array.isArray(node.testsMetadata) && (node.packageName || node.name)) out.push(node);
      for (const v of Object.values(node)) if (v && typeof v === "object") collect(v, out);
    }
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
        alias: Array.isArray(x.testAlias) ? x.testAlias.filter(Boolean) : [],
        price: num(x.consumerPrice), mrp: num(x.strikeOffPrice), fasting: !!Number(x.isFastingRequired || 0),
        params: (x.parameters || []).map((y) => (typeof y === "string" ? y : y?.name)).filter(Boolean),
      }));
      return {
        id: p.id ?? p.orangePackageId, name: p.packageName || p.name, price: num(p.consumerPrice), mrp: num(p.totalTestsPrice),
        params: num(p.numberOfParameters) ?? t.reduce((s, x) => s + x.params.length, 0),
        fasting: !!Number(p.isFastingRequired || 0), gender: p.genderDescription || null,
        tat: p.labTatString || p.appTatInformation?.tat_string || null,
        samples: Array.isArray(p.collectableSample) ? p.collectableSample : [], tests: t,
      };
    });
  }
  const getJson = (url, ms) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    return fetch(url, { signal: ctl.signal, cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .finally(() => clearTimeout(timer));
  };
  const fmt = (d) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

  function start(list, label) {
    packages = list.filter((p) => p.tests?.length);
    buildIndex();
    els.updated.textContent = `${label} · ${packages.length} packages · ${tests.size} tests`;
    loadHash();
    render();
    els.q.focus();
  }

  getJson(API_URL, 8000)
    .then((json) => {
      const list = slimLive(json);
      if (!list.length) throw new Error("no packages in live response");
      start(list, `Live from Orange Health API, ${fmt(Date.now())}`);
    })
    .catch((liveErr) => {
      console.warn("Live API unavailable, using saved snapshot:", liveErr.message);
      return getJson("data/packages.json", 15000).then((data) =>
        start(data.packages || [], `Saved from Orange Health API ${data.updatedAt ? fmt(data.updatedAt) : ""} (live call blocked by the browser)`)
      );
    })
    .catch((err) => {
      els.status.textContent = "Could not load package data (" + err.message + ").";
    });
})();
