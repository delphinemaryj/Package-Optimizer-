/* IS Compass: trainer and agent views over the audit tracker and the NHT programme. */
(() => {
  const TH = 80; // quality score target from the NHT programme
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const pd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
  const WK = new Date(TODAY); WK.setDate(WK.getDate() - ((WK.getDay() + 6) % 7));
  const MS = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
  const ml = (m) => pd(m).toLocaleString("en", { month: "short" });
  const fd = (d) => (typeof d === "string" ? pd(d) : d).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" });
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const f1 = (v) => (v == null ? "–" : (Math.round(v * 10) / 10).toFixed(1) + "%");
  const cls = (v) => (v == null ? "" : v >= 90 ? "hi" : v < TH ? "lo" : "");
  const ls = {
    get(k, d) { try { const v = localStorage.getItem("isc-" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("isc-" + k, JSON.stringify(v)); } catch (e) {} },
  };
  const toast = (t) => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 2400); };

  let D = { agents: [], audits: [], sessions: [] }, LINKS = [];
  let role = ls.get("role", "trainer"), me = ls.get("me", ""), sopTab = "chat", mon = "";

  const OMARK = '<svg class="omark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 5l3 7-3 7-3-7z" fill="#fff"/></svg>';
  const TABS = {
    trainer: [["team", "Team Dashboard"], ["nht", "NHT Planner"], ["cert", "OJT & Certification"], ["screen", "Chat → Call Screening"], ["tracker", "Audit Tracker"], ["sops", "SOPs"], ["docs", "Documents"]],
    agent: [["me", "My Scorecard"], ["path", "My Training Path"], ["move", "Move to IS Call"], ["sops", "SOPs"], ["docs", "Documents"]],
  };
  const LEDE = {
    trainer: "Run every batch from one place: team audit scores, the 22-day NHT plan, certification, chat to call screening and retrainings.",
    agent: "Your scores, your trainings and your next step, in one place. Pick your name to start.",
  };

  /* ---------- derived ---------- */
  const A = (id) => D.agents.find((a) => a.id === id);
  const months = () => [...new Set(D.audits.map((a) => a.month))].sort().slice(-6);
  const auditsOf = (id) => D.audits.filter((a) => a.agent === id).sort((x, y) => (x.month < y.month ? -1 : 1));
  const teamAvg = (m) => avg(D.audits.filter((a) => a.month === m).map((a) => +a.score));
  const overall = (list) => { const n = list.reduce((s, a) => s + (+a.audits || 1), 0); return n ? list.reduce((s, a) => s + a.score * (+a.audits || 1), 0) / n : null; };
  const sess = (id, type, from) => D.sessions.filter((s) => s.type === type && (!id || (s.agents || []).includes(id)) && (!from || (pd(s.date) >= from && pd(s.date) <= TODAY))).sort((a, b) => (a.date < b.date ? 1 : -1));
  const latest = (id) => auditsOf(id).slice(-1)[0];
  const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
  const chart = (data) => (data.length ? `<div class="cols">${data.map((d) => `<div class="col"><em>${d.v == null ? "–" : Math.round(d.v) + "%"}</em><i class="${d.v != null && d.v < TH ? "lo" : ""}" style="height:${d.v == null ? 0 : Math.max(4, ((d.v - 60) / 40) * 100)}%"></i></div>`).join("")}</div><div class="xl">${data.map((d) => `<span>${esc(d.l)}</span>`).join("")}</div>` : `<p class="plan-note">No audit scores yet.</p>`);
  const spark = (list) => `<span class="spark">${list.slice(-4).map((a) => `<i class="${a.score < TH ? "lo" : ""}" style="height:${Math.max(3, ((a.score - 60) / 40) * 22)}px"></i>`).join("")}</span>`;
  const link = (label) => LINKS.find((l) => l.label === label);
  const linkBtn = (label, txt) => { const l = link(label); return l && /^https:\/\//.test(l.url) ? `<a class="btn ghost" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(txt || label)}</a>` : ""; };
  const nhtDays = (start) => { const s0 = pd(start); return NHT.map((x) => { const d = new Date(s0); d.setDate(d.getDate() + x[0] - 1); return { date: d, n: x[0], ph: x[1], t: x[2], c: x[3], a: x[4] }; }); };
  const dayOf = (days) => days.findIndex((d) => +d.date === +TODAY);

  /* ---------- trainer views ---------- */
  function team() {
    const ms = months(), cur = ms[ms.length - 1], prev = ms[ms.length - 2], c = teamAvg(cur), p = teamAvg(prev), delta = c != null && p != null ? c - p : null;
    const flag = D.agents.filter((a) => { const l = latest(a.id); return l && l.month === cur && (l.score < TH || l.fatal > 0); });
    return `<div class="kpis">${kpi(f1(c), `Team audit, ${cur ? ml(cur) : "–"}${delta == null ? "" : ` <span class="${delta >= 0 ? "up" : "dn"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(1)}</span>`}`)}${kpi(f1(overall(D.audits.filter((a) => ms.includes(a.month)))), "Overall audit, last " + ms.length + " months")}${kpi(sess(null, "Retraining", MS).length, `Retrainings this month · ${sess(null, "Retraining", WK).length} this week`)}${kpi(sess(null, "Refresher", MS).length, `Refreshers this month · ${sess(null, "Refresher", WK).length} this week`)}${kpi(D.agents.filter((a) => a.stage !== "Live").length, "Agents in NHT or OJT")}</div>
    <div class="split"><div><div class="box"><h3>Team audit % by month</h3>${chart(ms.map((m) => ({ l: ml(m), v: teamAvg(m) })))}<p class="plan-note">Average of agent scores. Orange columns are below the ${TH}% quality target.</p></div>
    <div class="list-head small"><h2>Agent scorecard</h2></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Agent</th><th>Stage</th><th class="n">Latest</th><th>Trend</th><th class="n">Overall</th><th class="n">Retrain. (mo)</th><th class="n">Refresh. (mo)</th></tr></thead><tbody>${D.agents.map((a) => { const au = auditsOf(a.id), l = au[au.length - 1]; return `<tr><td><b>${esc(a.name)}</b><span class="sub">${esc(a.team)}</span></td><td><span class="pill ${a.stage === "Live" ? "" : "o"}">${esc(a.stage)}</span></td><td class="n"><span class="sc ${cls(l?.score)}">${l ? esc(l.score) + "%" : "–"}</span></td><td>${au.length ? spark(au) : ""}</td><td class="n">${f1(overall(au))}</td><td class="n">${sess(a.id, "Retraining", MS).length}</td><td class="n">${sess(a.id, "Refresher", MS).length}</td></tr>`; }).join("")}</tbody></table></div></div>
    <aside class="panel sticky"><p class="eyebrow">Needs attention in ${cur ? ml(cur) : "this month"}</p><div class="big ${flag.length ? "mid" : ""}">${flag.length}</div><span class="verdict ${flag.length ? "mid" : ""}">${flag.length ? `agent${flag.length > 1 ? "s" : ""} below ${TH}% or with a fatal error` : "Everyone is on target"}</span>
    ${flag.map((a) => { const l = latest(a.id), r = sess(a.id, "Retraining")[0]; return `<div class="line"><span><b>${esc(a.name)}</b><span class="note">${l.fatal > 0 ? "Fatal error · " : ""}${r ? "Last retraining " + fd(r.date) : "No retraining yet"}</span></span><span class="sc lo">${esc(l.score)}%</span></div>`; }).join("")}
    <div class="next"><b>Next step</b>Book a retraining on the weakest audit parameter and add it to the tracker so the agent sees it.</div></aside></div>`;
  }
  function nht() {
    const start = ls.get("nhtStart", iso(WK)), days = nhtDays(start), t = dayOf(days), done = ls.get("nht-" + start, []);
    const nextA = days.find((d) => /Assessment|certification/i.test(d.t) && d.date >= TODAY), cert = days[days.length - 1];
    const status = TODAY < days[0].date ? "Starts " + fd(days[0].date) : TODAY > cert.date ? "Batch complete" : t >= 0 ? "Today is Day " + days[t].n : "Week-off today";
    return `<div class="split"><div><div class="days">${days.map((d, i) => `<div class="day ${d.ph === "Classroom" ? "" : d.ph === "Certification" ? "cert" : "ojt"} ${i === t ? "today" : ""} ${done.includes(i) ? "done" : ""}"><div class="d">Day ${d.n}<small>${fd(d.date)}</small></div><div><span class="pill ${d.ph === "Classroom" ? "o" : ""}">${esc(d.ph)}</span><h4 style="margin-top:6px">${esc(d.t)}</h4><p>${esc(d.c)}</p><span class="sub">Assess: ${esc(d.a)}</span></div><input type="checkbox" class="chk" data-act="nht" data-i="${i}" aria-label="Day ${d.n} delivered" ${done.includes(i) ? "checked" : ""}></div>`).join("")}</div><p class="plan-note">Days 7, 14 and 21 are week-offs. Ticks are saved in this browser.</p></div>
    <aside class="panel sticky"><p class="eyebrow">Batch at a glance</p><div class="form" style="margin-bottom:12px"><label>Batch start (Day 1)<input type="date" id="nhtStart" value="${esc(start)}"></label></div>
    <h3>${status}</h3>${t >= 0 ? `<p><b>${esc(days[t].t)}</b><br>${esc(days[t].c)}</p>` : ""}
    <ul class="plan-lines"><li><span>Classroom</span><b>${fd(days[0].date)} – ${fd(days[5].date)}</b></li><li><span>OJT (Concurrency 1)</span><b>${fd(days[6].date)} – ${fd(days[17].date)}</b></li><li><span>Next assessment</span><b>${nextA ? fd(nextA.date) : "–"}</b></li><li><span>Certification</span><b>${fd(cert.date)}</b></li><li><span>Delivered</span><b>${done.length} of ${days.length} days</b></li></ul>
    <div class="next"><b>Share on Day 1 and 2</b>Website, OMS, FreshChat, FreshDesk, Ozonetel, LSQ, HeatMap and both SOP sheets, all in Documents.</div></aside></div>`;
  }
  const band = (s) => (s >= 80 ? ["Pass", "", "Cleared: move to production on Concurrency 1."] : s >= 65 ? ["Needs shadowing", "mid", "3 days shadowing with a senior, then recertification."] : s >= 50 ? ["Refresher", "mid", "3–4 days refresher, shadowing, then recertification."] : ["Not cleared", "lo", "Refer to HR."]);
  function cert() {
    const v = ls.get("cert", { a1: 84, a2: 78 }), s = (Number(v.a1) + Number(v.a2)) / 2, [b, c, n] = band(s);
    return `<div class="split"><div>
    <div class="links">${[["Week 1 · Days 1–6", "Classroom", "5 classroom days, tool simulations, 80+ tests, then shadowing seniors."], ["Weeks 2–3 · Days 8–20", "OJT, Concurrency 1", "Live chat with a buddy trainer, daily feedback. Assessments on Day 13 and Day 20 (50 Qs each)."], ["Day 22", "Certification", "Combined score of both assessments: process, tools, products, escalation."]].map((p) => `<div class="lk"><span>${esc(p[0])}</span><b>${esc(p[1])}</b><span>${esc(p[2])}</span></div>`).join("")}</div>
    <div class="list-head small"><h2>Certification bands</h2></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Score</th><th>Result</th><th>Next step</th></tr></thead><tbody>${[["≥ 80%", 80], ["65–79%", 70], ["50–64%", 55], ["Below 50%", 0]].map(([r, x]) => { const k = band(x); return `<tr><td><b>${r}</b></td><td><span class="pill ${k[1] ? "o" : ""}">${k[0]}</span></td><td>${k[2]}</td></tr>`; }).join("")}</tbody></table></div>
    <div class="list-head small"><h2>Concurrency after certification</h2></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Level</th><th>When</th><th>Gate</th><th>AHT</th></tr></thead><tbody><tr><td><b>C1</b></td><td>2 weeks OJT</td><td>Default for all new agents</td><td>Under 20–25 min</td></tr><tr><td><b>C2</b></td><td>1st week in production</td><td>OJT score ≥ 80%</td><td>Under 15–20 min, +5 days grace</td></tr><tr><td><b>C3</b></td><td>2nd week in production</td><td>Audit score ≥ 80%</td><td>Under 15–20 min, +5 days grace</td></tr></tbody></table></div>
    <div class="list-head small"><h2>Quality targets in production</h2></div><div class="box">${QT.map((q) => `<div class="line"><span>${esc(q[0])}</span><b>${esc(q[1])}</b></div>`).join("")}</div></div>
    <aside class="panel sticky"><p class="eyebrow">Certification calculator</p><div class="form" id="certf"><label>Assessment 1 (Day 13)<input type="number" min="0" max="100" id="a1" value="${esc(v.a1)}"></label><label>Assessment 2 (Day 20)<input type="number" min="0" max="100" id="a2" value="${esc(v.a2)}"></label></div>
    <div class="big ${c}" style="margin-top:14px">${f1(s)}</div><span class="verdict ${c}">${b}</span><p>${n}</p><div class="next"><b>Then</b>${s >= 80 ? "C2 needs an OJT score of 80% or more in week 1 of production; C3 needs an audit score of 80% or more in week 2." : "Book the recertification date now and add it to the NHT sheet."}</div></aside></div>`;
  }
  const MOCK = [["Opening and disclosure", 10], ["Probing", 20], ["Product knowledge", 20], ["Recommendation (optimizer)", 15], ["Objection handling", 15], ["Voice and empathy", 10], ["Closing and booking", 10]];
  function screen() {
    const v = ls.get("mock", MOCK.map(() => 8)), fat = ls.get("mockFatal", false), tot = MOCK.reduce((s, m, i) => s + (m[1] * (Number(v[i]) || 0)) / 10, 0), pass = tot >= 80 && !fat;
    return `<div class="split"><div><div class="box"><h3>Screening process</h3><ol class="steps"><li><h4>Eligibility</h4>Agent checks "Move to IS Call" in their view and applies with team lead approval.</li><li><h4>Voice and language check</h4>5-minute recorded read-aloud and free speech.</li><li><h4>Product quiz</h4>20 questions, pass at 80%.</li><li><h4>Mock calls</h4>Two role-plays: a fresh lead and an objection-heavy customer. Score them here.</li><li><h4>Panel decision</h4>Trainer and IS Call team lead agree; agent starts calling OJT.</li></ol></div>
    <div class="box"><h3>Eligibility to apply</h3>${ELIG.map((e) => `<div class="line"><span>${esc(e[0])}</span><b>${esc(e[1])}</b></div>`).join("")}<p class="plan-note">Draft criteria. Share the screening sheet to replace them.</p></div></div>
    <aside class="panel sticky"><p class="eyebrow">Mock call scorecard</p><div class="big ${pass ? "" : "lo"}" style="margin-top:0">${f1(tot)}</div><span class="verdict ${pass ? "" : "lo"}">${pass ? "Pass: move to panel" : fat ? "Not cleared: fatal error" : "Below the 80% pass mark"}</span><p class="plan-note">Score each parameter 0–10. Pass mark 80% with no fatal error.</p><div class="form" id="mockf">${MOCK.map((m, i) => `<label>${esc(m[0])} <span class="sub">${m[1]}%</span><input type="number" min="0" max="10" data-i="${i}" value="${esc(v[i])}"></label>`).join("")}</div>
    <label class="check" style="display:flex;gap:8px;margin-top:12px;font-weight:600"><input type="checkbox" id="mockFatal" ${fat ? "checked" : ""}> Fatal error on the call</label>
    </aside></div>`;
  }
  function tracker() {
    const ms = months(); if (!mon) mon = ms[ms.length - 1] || "";
    return `${D.sample ? `<div class="banner">Showing sample agents and scores. Connect the audit tracker sheet to show your team (see README).</div>` : ""}
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Agent</th>${ms.map((m) => `<th class="n">${ml(m)}</th>`).join("")}<th class="n">Overall</th><th class="n">Retrainings</th><th class="n">Refreshers</th></tr></thead><tbody>${D.agents.map((a) => { const au = auditsOf(a.id); return `<tr><td><b>${esc(a.name)}</b><span class="sub">${esc(a.team)} · ${esc(a.stage)}</span></td>${ms.map((m) => { const x = au.find((y) => y.month === m); return `<td class="n">${x ? `<span class="sc ${cls(+x.score)}">${esc(x.score)}</span>${x.fatal > 0 ? '<span class="f">F</span>' : ""}` : '<span class="sub">–</span>'}</td>`; }).join("")}<td class="n"><b>${f1(overall(au))}</b></td><td class="n">${sess(a.id, "Retraining").length}</td><td class="n">${sess(a.id, "Refresher").length}</td></tr>`; }).join("")}${ms.length ? `<tr><td><b>Team</b></td>${ms.map((m) => `<td class="n"><b>${Math.round(teamAvg(m))}</b></td>`).join("")}<td class="n"><b>${f1(overall(D.audits.filter((a) => ms.includes(a.month))))}</b></td><td></td><td></td></tr>` : ""}</tbody></table></div><p class="plan-note">Overall is weighted by audits done each month. F = fatal error.</p>
    <div class="list-head"><h2>Retrainings and refreshers</h2><div class="controls"><label>Type <select id="stype"><option value="">All</option><option>Retraining</option><option>Refresher</option></select></label></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Topic</th><th>Agents</th></tr></thead><tbody id="sbody">${sessRows("")}</tbody></table></div>`;
  }
  const sessRows = (t) => D.sessions.filter((s) => !t || s.type === t).sort((a, b) => (a.date < b.date ? 1 : -1)).map((s) => `<tr><td style="white-space:nowrap">${fd(s.date)}</td><td><span class="pill ${s.type === "Retraining" ? "o" : ""}">${esc(s.type)}</span></td><td>${esc(s.topic)}</td><td>${(s.agents || []).map((i) => esc(A(i)?.name || i)).join(", ")}</td></tr>`).join("") || `<tr><td colspan="4">No sessions yet.</td></tr>`;

  /* ---------- shared views ---------- */
  function sops() {
    const s = SOP[sopTab];
    return `<div class="seg"><button data-act="sop" data-v="chat" aria-pressed="${sopTab === "chat"}">IS Chat</button><button data-act="sop" data-v="call" aria-pressed="${sopTab === "call"}">IS Calling</button>${linkBtn(sopTab === "chat" ? "SOP: IS Chat" : "SOP: IS Calling", "Open full SOP sheet")}</div>
    <div class="split"><div class="box"><h3>${esc(s.title)}</h3><p class="plan-note">${esc(s.sla)}</p><ol class="steps">${s.steps.map(([t, d, q]) => `<li><h4>${esc(t)}</h4>${esc(d)}${q ? `<span class="say">“${esc(q)}”</span>` : ""}</li>`).join("")}</ol></div>
    <aside class="panel sticky"><p class="eyebrow">Always</p>${s.must.map((x) => `<div class="line"><span>${esc(x)}</span><span class="ok">✓</span></div>`).join("")}<p class="eyebrow" style="margin-top:14px">Never</p>${s.never.map((x) => `<div class="line"><span>${esc(x)}</span><span class="no">✕</span></div>`).join("")}<p class="plan-note" style="margin-top:10px">Steps are sample text until the SOP sheets are added.</p></aside></div>`;
  }
  function docs() {
    const g = {}; LINKS.forEach((l) => (g[l.group] = g[l.group] || []).push(l));
    return Object.entries(g).map(([k, list]) => `<div class="list-head small"><h2>${esc(k)}</h2></div><div class="links">${list.map((l) => /^https:\/\//.test(l.url || "") ? `<a class="lk" href="${esc(l.url)}" target="_blank" rel="noopener"><b>${esc(l.label)} ↗</b><span>${esc(l.note)}</span></a>` : `<div class="lk"><b>${esc(l.label)}</b><span>${esc(l.note)}</span><span class="missing">Link not added yet</span></div>`).join("")}</div>`).join("") + `<p class="plan-note" style="margin-top:14px">Links live in compass/data/links.json.</p>`;
  }

  /* ---------- agent views ---------- */
  const pick = () => `<div class="empty">Pick your name at the top to see your scores.</div>`;
  function mine() {
    const a = A(me); if (!a) return pick();
    const au = auditsOf(a.id), l = au[au.length - 1], ov = overall(au), all = [...sess(a.id, "Retraining"), ...sess(a.id, "Refresher")].sort((x, y) => (x.date < y.date ? 1 : -1));
    const c = !l ? "" : l.score >= TH && !l.fatal ? "" : l.score >= TH - 5 ? "mid" : "lo";
    return `<div class="kpis">${kpi(f1(ov), "My overall audit %")}${kpi(l ? esc(l.score) + "%" : "–", l ? "Latest, " + ml(l.month) : "Latest")}${kpi(sess(a.id, "Retraining", WK).length, "Retrainings this week")}${kpi(sess(a.id, "Retraining", MS).length, "Retrainings this month")}${kpi(sess(a.id, "Refresher", MS).length, "Refreshers this month")}</div>
    <div class="split"><div><div class="box"><h3>My audit % by month</h3>${chart(au.slice(-6).map((x) => ({ l: ml(x.month), v: +x.score })))}</div>
    <div class="list-head small"><h2>Trainings I've attended (${all.length})</h2></div><div class="box">${all.map((s) => `<div class="line"><span>${esc(s.topic)}<span class="note">${fd(s.date)}</span></span><span class="pill ${s.type === "Retraining" ? "o" : ""}">${esc(s.type)}</span></div>`).join("") || '<p class="plan-note">None logged yet.</p>'}</div></div>
    <aside class="panel sticky"><p class="eyebrow">${esc(a.name)} · ${esc(a.team)} · ${esc(a.stage)}</p><div class="big ${c}">${l ? esc(l.score) + "%" : "–"}</div><span class="verdict ${c}">${!l ? "No audits yet" : l.fatal ? "Fatal error this month" : l.score >= TH ? `On target (${TH}%+)` : `Below the ${TH}% target`}</span>
    <p>${!l ? "Your first audits will show here." : l.score >= TH && !l.fatal ? "Great work. Keep your booking accuracy and FRT on track to stay here." : "Your trainer will plan a retraining with you. Review the SOP steps you missed in your last audit."}</p>
    <div class="next"><b>Targets</b>${QT.map((q) => `${esc(q[0])} ${esc(q[1])}`).join(" · ")}</div></aside></div>`;
  }
  function path() {
    const a = A(me); if (!a) return pick();
    const days = nhtDays(a.doj || iso(TODAY)), t = dayOf(days), live = a.stage === "Live";
    return `<div class="split"><div>${live ? `<div class="banner" style="background:#e3f6ef;color:#0b5c45">You've completed NHT and OJT. Here's the programme for reference.</div>` : ""}<div class="days">${days.map((d, i) => `<div class="day ${d.ph === "Classroom" ? "" : d.ph === "Certification" ? "cert" : "ojt"} ${i === t ? "today" : ""} ${!live && d.date < TODAY ? "done" : ""}"><div class="d">Day ${d.n}<small>${fd(d.date)}</small></div><div><span class="pill ${d.ph === "Classroom" ? "o" : ""}">${esc(d.ph)}</span><h4 style="margin-top:6px">${esc(d.t)}</h4><p>${esc(d.c)}</p></div><span class="sub">${esc(d.a)}</span></div>`).join("")}</div></div>
    <aside class="panel sticky"><p class="eyebrow">My training path</p><h3>${live ? "Certified and live" : t >= 0 ? "Today: Day " + days[t].n : TODAY < days[0].date ? "Starts " + fd(days[0].date) : "In progress"}</h3>
    <ul class="plan-lines"><li><span>Assessment 1</span><b>${fd(days[11].date)}</b></li><li><span>Assessment 2</span><b>${fd(days[17].date)}</b></li><li><span>Certification</span><b>${fd(days[18].date)}</b></li></ul>
    <p class="eyebrow">To pass certification</p>${[["80% or more", "Move to production"], ["65–79%", "3 days shadowing + recertification"], ["50–64%", "Refresher + recertification"]].map((x) => `<div class="line"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
    <div class="next"><b>Stuck on a test?</b>The Inside Sales Guide Book and the Package Optimizer have every test and package.</div></aside></div>`;
  }
  const ELIG = [["Time in IS Chat", "3 months or more"], ["Average audit, last 3 months", "80% or more"], ["Chat conversion", "18% or more"], ["Fatal errors, last 3 months", "None"]];
  function move() {
    const a = A(me); if (!a) return pick();
    const tenure = Math.max(0, (TODAY.getFullYear() - pd(a.doj).getFullYear()) * 12 + TODAY.getMonth() - pd(a.doj).getMonth());
    const l3 = auditsOf(a.id).slice(-3), av = avg(l3.map((x) => +x.score)), fat = l3.reduce((s, x) => s + (+x.fatal || 0), 0), conv = ls.get("conv-" + a.id, "");
    const C = [["Time in IS Chat", tenure >= 3, tenure + " months"], ["Average audit, last 3 months", av != null && av >= TH, f1(av)], ["Chat conversion", conv !== "" && +conv >= 18, conv === "" ? "Enter below" : conv + "%"], ["Fatal errors, last 3 months", fat === 0, String(fat)]];
    const ok = C.every((c) => c[1]);
    if (a.team === "IS Call") return `<div class="empty ok">You're already on IS Call. Use My Scorecard to track your audits.</div>`;
    return `<div class="split"><div class="box"><h3>How the move works</h3><ol class="steps"><li><h4>Check you're eligible</h4>The panel on the right uses your audit scores from the tracker.</li><li><h4>Apply</h4>Fill the application form with your team lead's approval.</li><li><h4>Voice and language check</h4>5 minutes: read aloud and free speech.</li><li><h4>Product quiz</h4>20 questions, 80% to pass.</li><li><h4>Mock calls</h4>Two role-plays with the trainer, scored on opening, probing, product knowledge, recommendation, objection handling, empathy and closing.</li><li><h4>Panel decision</h4>If cleared, you start calling OJT.</li></ol>${linkBtn("Chat to Call application form", "Open application form")}</div>
    <aside class="panel sticky"><p class="eyebrow">Can I apply today?</p>${C.map((c) => `<div class="line"><span>${esc(c[0])}</span><span class="${c[1] ? "ok" : "no"}">${esc(c[2])} ${c[1] ? "✓" : "✕"}</span></div>`).join("")}
    <div class="form" style="margin-top:10px"><label>My chat conversion % (from CRM)<input type="number" id="conv" min="0" max="100" value="${esc(conv)}"></label></div>
    <span class="verdict ${ok ? "" : "lo"}" style="margin-top:12px">${ok ? "Eligible: you can apply" : "Not yet eligible"}</span><p class="plan-note">Draft criteria; your trainer confirms the final rules.</p></aside></div>`;
  }

  /* ---------- shell ---------- */
  const V = { team, nht, cert, screen, tracker, sops, docs, me: mine, path, move };
  function render() {
    const tabs = TABS[role]; let r = location.hash.slice(1); if (!tabs.some((t) => t[0] === r)) r = tabs[0][0];
    $("#tabs").innerHTML = tabs.map(([k, l]) => `<a role="tab" href="#${k}" data-tab="${k}" aria-selected="${k === r}">${OMARK}${esc(l)}</a>`).join("") + `<a class="ext" href="../">${OMARK}Package Optimizer</a>`;
    document.querySelectorAll("[data-role]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.role === role));
    $("#mePick").hidden = role !== "agent";
    $("#me").innerHTML = `<option value="">Choose…</option>` + D.agents.map((a) => `<option value="${esc(a.id)}" ${a.id === me ? "selected" : ""}>${esc(a.name)}</option>`).join("");
    $("#lede").textContent = LEDE[role];
    $("#view").innerHTML = V[r]();
  }
  const rerenderKeep = () => { const id = document.activeElement?.id, di = document.activeElement?.dataset?.i; render(); const el = id ? document.getElementById(id) : di != null ? document.querySelector(`#mockf input[data-i="${di}"]`) : null; if (el) { el.focus(); const v = el.value; if (el.type === "number") { el.value = ""; el.value = v; } } };

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-role],[data-act]"); if (!b || b.tagName === "INPUT") return;
    if (b.dataset.role) { role = b.dataset.role; ls.set("role", role); history.replaceState(null, "", "#" + TABS[role][0][0]); render(); }
    else if (b.dataset.act === "sop") { sopTab = b.dataset.v; render(); }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "me") { me = t.value; ls.set("me", me); render(); }
    else if (t.id === "nhtStart" && t.value) { ls.set("nhtStart", t.value); render(); }
    else if (t.dataset.act === "nht") { const k = "nht-" + ls.get("nhtStart", iso(WK)), d = new Set(ls.get(k, [])); t.checked ? d.add(+t.dataset.i) : d.delete(+t.dataset.i); ls.set(k, [...d]); render(); }
    else if (t.id === "mockFatal") { ls.set("mockFatal", t.checked); render(); }
    else if (t.id === "stype") { $("#sbody").innerHTML = sessRows(t.value); }
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.closest("#certf")) { ls.set("cert", { a1: +$("#a1").value || 0, a2: +$("#a2").value || 0 }); rerenderKeep(); }
    else if (t.closest("#mockf")) { const v = [...document.querySelectorAll("#mockf input")].map((x) => Math.min(10, Math.max(0, +x.value || 0))); ls.set("mock", v); rerenderKeep(); }
    else if (t.id === "conv") { ls.set("conv-" + me, t.value); rerenderKeep(); }
  });
  window.addEventListener("hashchange", () => { render(); window.scrollTo({ top: 0 }); });

  Promise.all([fetch("data/tracker.json", { cache: "no-store" }).then((r) => r.json()), fetch("data/links.json", { cache: "no-store" }).then((r) => r.json())])
    .then(([t, l]) => { D = t; LINKS = l; $("#updated").textContent = "Tracker updated " + fd(t.updated || iso(TODAY)) + (t.sample ? " · sample data" : ""); render(); })
    .catch(() => { $("#view").innerHTML = '<p class="status">Could not load the tracker data. Refresh to try again.</p>'; });
})();
