// ASCEND Discover · Medicare claims. Every view reads the server's API: the live Postgres database (CMS
// DE-SynPUF, synthetic Medicare claims; the package names which database), Discover's output and the knowledge graph.
{
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => (n == null || Number.isNaN(n) ? "–" : Number(n).toLocaleString("en-US"));
const get = async (u) => (await fetch(u)).json();
const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) : null);
const human = (s) => String(s).replace(/_/g, " ");
const DAY = 864e5;
const dur = (ms) => { const d = ms / DAY; return d >= 730 ? `${(d / 365.25).toFixed(1)} yr` : d >= 60 ? `${Math.round(d / 30.44)} mo` : d >= 2 ? `${Math.round(d)} d` : `${Math.round(d * 24)} h`; };
const pct = (x) => `${Math.round(x * 100)}%`;
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

const loaded = {};
let OV, LB = { activities: {}, processes: {} };
const actName = (a) => LB.activities[a] || human(String(a).split(".").pop().replace(/#.*/, ""));
const procName = (t) => (LB.processes[t] || {}).name || human(t);
function go(view) {
  $$("nav button[data-view]").forEach((x) => x.classList.toggle("on", x.dataset.view === view));
  $$(".view").forEach((v) => v.classList.toggle("on", v.id === view));
  if (view !== "graph" && GX) GX.pause();
  if (!loaded[view] && INIT[view]) { loaded[view] = true; INIT[view](); }
  window.scrollTo(0, 0);
}
$$("nav button[data-view]").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));
$("#nav-search").addEventListener("click", () => { go("graph"); setTimeout(() => $("#g-q").focus(), 50); });
const figs = (list) => list.map((f) => `<div class="fg ${f.cls || ""}"><span>${esc(f.l)}</span><b>${esc(f.v)}</b></div>`).join("");

// ======================================================================= overview
async function initHome() {
  [OV, LB] = await Promise.all([get("/api/overview"), get("/api/labels")]);
  // A database without the DE-SynPUF tables has no spend, findings or charts: the overview shows the
  // database and what Discover found in it, and the SynPUF panels are hidden.
  if (!OV.spend.length) return initHomePlain();
  const a = OV.alerts, c = OV.counts || {}, P = OV.population;
  const y9 = OV.spend.find((r) => r.year === 2009) || OV.spend[OV.spend.length - 1];
  const tot9 = y9.ip + y9.op + y9.car;
  $("#h-title").textContent = `${a.length} findings need attention across ${num(P.bene)} Medicare beneficiaries`;
  $("#h-sub").textContent = `${num(P.claims)} inpatient, outpatient, physician and prescription claims for ${num(P.bene)} synthetic beneficiaries, 2008 to 2010, read live from the claims database ${OV.package.database}. CMS DE-SynPUF data: no real patients.`;
  $("#h-figs").innerHTML = figs([
    { v: num(P.bene), l: "beneficiaries" }, { v: num(P.claims), l: "claims and fills" },
    { v: `$${(tot9 / 1e6).toFixed(0)}M`, l: `Medicare reimbursement ${y9.year}` }, { v: `$${num(Math.round(tot9 / y9.bene))}`, l: `per beneficiary ${y9.year}`, cls: "alert" },
  ]);
  $("#inc-title").textContent = "Medicare reimbursement by service, per year";
  drawSpendChart($("#inc-fig svg"), OV.spend);
  const k0 = OV.byConds[0], k8 = OV.byConds[OV.byConds.length - 1];
  $("#est-title").textContent = `Annual cost per beneficiary rises ${Math.round(k8.avg / Math.max(1, k0.avg))}× from no chronic condition to ${k8.k}+`;
  drawCondChart($("#est-fig svg"), OV.byConds);
  const lvc = (l) => (l === "critical" ? "var(--red)" : l === "high" ? "var(--amber)" : "var(--grey)");
  $("#alerts").innerHTML = a.map((w, i) => `<div class="al"><div><div class="v">${esc(w.value)}</div><span class="lv"><i style="background:${lvc(w.level)}"></i>${esc(w.level[0].toUpperCase() + w.level.slice(1))}</span></div>
    <div><h4>${esc(w.title)}</h4><p>${esc(w.detail)}</p><small>From ${esc(w.source)}</small></div>
    <div class="acts"><button class="btn primary" data-ask="${i}">Ask why</button></div></div>`).join("");
  $$("[data-ask]").forEach((b) => b.addEventListener("click", () => { go("ask"); askQ(a[b.dataset.ask].question); }));
  const d = OV.discover, g = OV.graph, s = OV.sources;
  $("#lineage").innerHTML = [
    ["sources", "Sources", `${s.tables} tables`, `${num(s.rows)} rows in PostgreSQL · ${d.declared} foreign keys`],
    ["process", "Discover", `${d.processes} processes`, `${d.links + d.declared} links · ${num(d.rules)} rules`],
    ["graph", "Enterprise context", `${num(g.nodes)} nodes`, `${num(g.edges)} relationships · ${g.concepts} concepts`],
    ["ask", "Agent", OV.agent.ready ? "Live" : "Off", OV.agent.ready ? "Claude, answering from all of it with sources" : "Needs an AWS sign-in: aws sso login --profile forge"],
  ].map(([v, h, b, s2]) => `<div class="lin" data-v="${v}"><h5>${h}</h5><b>${esc(b)}</b><span>${esc(s2)}</span></div>`).join("");
  $$(".lin").forEach((e) => e.addEventListener("click", () => go(e.dataset.v)));
  $("#agent-alert").onclick = () => liveAlert(a.map((x) => x.title));
  $("#status").innerHTML = `<span class="av">MC</span><div><b>Medicare claims · synthetic</b><small><span class="live" style="${OV.agent.ready ? "" : "background:var(--red)"}"></span>${OV.agent.ready ? "Agent live" : "Agent off"} · CMS DE-SynPUF</small></div>`;
}
function initHomePlain() {
  const d = OV.discover, g = OV.graph, s = OV.sources, db = OV.package.database;
  $("#h-title").textContent = `What Discover found in ${db}`;
  $("#h-sub").textContent = `${s.tables} tables and ${num(s.rows)} rows, read live from the PostgreSQL database ${db}.`;
  $("#h-figs").innerHTML = figs([{ v: s.tables, l: "tables" }, { v: num(s.rows), l: "rows" }, { v: d.processes, l: "processes mined" }, { v: num(d.rules), l: "rules mined" }]);
  $("#inc-title").closest(".grid2").hidden = true;
  $("#alerts").hidden = true; $("#alerts-live").hidden = true; $("#agent-alert").closest("h2").hidden = true;
  $("#lineage").innerHTML = [
    ["sources", "Sources", `${s.tables} tables`, `${num(s.rows)} rows in PostgreSQL · ${d.declared} foreign keys`],
    ["process", "Discover", `${d.processes} processes`, `${d.links + d.declared} links · ${num(d.rules)} rules`],
    ["graph", "Enterprise context", `${num(g.nodes)} nodes`, `${num(g.edges)} relationships · ${g.concepts} concepts`],
    ["ask", "Agent", OV.agent.ready ? "Live" : "Off", OV.agent.ready ? "Claude, answering from all of it with sources" : "Needs an AWS sign-in: aws sso login --profile forge"],
  ].map(([v, h, b, s2]) => `<div class="lin" data-v="${v}"><h5>${h}</h5><b>${esc(b)}</b><span>${esc(s2)}</span></div>`).join("");
  $$(".lin").forEach((e) => e.addEventListener("click", () => go(e.dataset.v)));
  $("#status").innerHTML = `<span class="av">DB</span><div><b>${esc(db)}</b><small><span class="live" style="${OV.agent.ready ? "" : "background:var(--red)"}"></span>${OV.agent.ready ? "Agent live" : "Agent off"} · ASCEND Discover</small></div>`;
}
function sized(svg) { const r = svg.getBoundingClientRect(); return [Math.max(300, r.width), Math.max(200, r.height)]; }
const SVC = [["ip", "#123152", "Inpatient"], ["op", "#2779c2", "Outpatient"], ["car", "#86c2f1", "Physician (carrier)"]];
function drawSpendChart(svg, rows) {
  const draw = () => {
    const [W, H] = sized(svg); svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const L = 48, R = 8, T = 12, B = 26, n = rows.length, bw = (W - L - R) / n;
    const max = Math.max(...rows.map((r) => r.ip + r.op + r.car)), step = 10 ** Math.floor(Math.log10(max)), top = Math.ceil(max / step) * step;
    const Y = (v) => H - B - (v / top) * (H - T - B);
    for (let v = 0; v <= top; v += top / 4) { el("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "#f1f5f9" }, svg); const t = el("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: "#64748b" }, svg); t.textContent = `$${Math.round(v / 1e6)}M`; }
    rows.forEach((r, i) => {
      const x = L + i * bw + bw * 0.22, w = bw * 0.56; let acc = 0;
      for (const [k, col, name] of SVC) {
        const h = Y(0) - Y(r[k]); const rc = el("rect", { x, y: Y(acc + r[k]), width: w, height: h, fill: col }, svg); acc += r[k];
        el("title", {}, rc).textContent = `${r.year} · ${name}: $${(r[k] / 1e6).toFixed(1)}M`;
      }
      const t = el("text", { x: x + w / 2, y: H - 8, "text-anchor": "middle", "font-size": 11, fill: "#64748b" }, svg); t.textContent = r.year;
      const tt = el("text", { x: x + w / 2, y: Y(acc) - 5, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: "#0f172a" }, svg); tt.textContent = `$${(acc / 1e6).toFixed(0)}M`;
    });
  };
  draw(); new ResizeObserver(draw).observe(svg.parentElement);
}
function drawCondChart(svg, rows) {
  const draw = () => {
    const [W, H] = sized(svg); svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const L = 48, R = 8, T = 12, B = 26, n = rows.length, bw = (W - L - R) / n;
    const max = Math.max(...rows.map((r) => r.avg)), step = 10 ** Math.floor(Math.log10(max)), top = Math.ceil(max / step) * step;
    const Y = (v) => H - B - (v / top) * (H - T - B);
    for (let v = 0; v <= top; v += top / 4) { el("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "#f1f5f9" }, svg); const t = el("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: "#64748b" }, svg); t.textContent = `$${num(Math.round(v))}`; }
    rows.forEach((r, i) => {
      const x = L + i * bw + bw * 0.16, w = bw * 0.68, hot = r.k >= 4;
      const rc = el("rect", { x, y: Y(r.avg), width: w, height: Y(0) - Y(r.avg), fill: hot ? "#d9673f" : "#2779c2", rx: 2 }, svg);
      el("title", {}, rc).textContent = `${r.k}${r.k === 8 ? "+" : ""} chronic condition${r.k === 1 ? "" : "s"} · ${num(r.bene)} beneficiaries · $${num(Math.round(r.avg))} a year`;
      const t = el("text", { x: x + w / 2, y: H - 8, "text-anchor": "middle", "font-size": 11, fill: "#64748b" }, svg); t.textContent = r.k === 8 ? "8+" : r.k;
      if (r.k === 0 || r.k === 8) { const tt = el("text", { x: x + w / 2, y: Y(r.avg) - 5, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: "#0f172a" }, svg); tt.textContent = `$${num(Math.round(r.avg))}`; }
    });
    const lab = el("text", { x: L + (W - L - R) / 2, y: H - 0, "text-anchor": "middle", "font-size": 10.5, fill: "#94a3b8" }, svg); lab.textContent = "chronic conditions flagged in 2009";
  };
  draw(); new ResizeObserver(draw).observe(svg.parentElement);
}
// A plain equirectangular frame for the contiguous US, scaled by the cosine of its middle latitude.
function usProjector(box, W, H, pad = 6) {
  const k = Math.cos(((box.s + box.n) / 2) * Math.PI / 180);
  const s = Math.min((W - 2 * pad) / ((box.e - box.w) * k), (H - 2 * pad) / (box.n - box.s));
  const ox = (W - (box.e - box.w) * k * s) / 2, oy = (H - (box.n - box.s) * s) / 2;
  return (lat, lon) => [ox + (lon - box.w) * k * s, oy + (box.n - lat) * s];
}

// ======================================================================= data sources
const ERD_POS = { carrier_claim_diagnoses: [20, 20], carrier_claims: [20, 150], carrier_claim_lines: [20, 290], prescription_drug_events: [20, 440], chronic_conditions: [20, 580],
  beneficiary_years: [500, 20], beneficiaries: [500, 170], beneficiary_year_conditions: [500, 330], outpatient_claims: [500, 470],
  inpatient_claim_diagnoses: [980, 20], inpatient_claims: [980, 150], inpatient_claim_procedures: [980, 290], outpatient_claim_diagnoses: [980, 440], outpatient_claim_hcpcs: [980, 580], outpatient_claim_procedures: [980, 720] };
const parseRef = (s) => { const i = s.indexOf("."); return { t: s.slice(0, i), cols: s.slice(i + 1).replace(/[()]/g, "").split(",").map((x) => x.trim()) }; };
async function initSources() {
  const [src, rr] = await Promise.all([get("/api/sources"), get("/api/rules")]);
  const rows = src.database.tables.reduce((a, t) => a + t.rows, 0);
  rr.joins = rr.joins.filter((j) => j.status !== "candidate");
  const decl = rr.joins.filter((j) => j.origin === "declared"), disc = rr.joins.filter((j) => j.origin === "discover");
  $("#s-sub").textContent = `One live PostgreSQL database, ${src.database.name}${src.database.tables.some((t) => t.name === "beneficiaries") ? ": CMS DE-SynPUF synthetic Medicare claims" : ""}. The schema declares ${decl.length} foreign keys, and Discover read them and the data to confirm every link${disc.length ? `, finding ${disc.length} more on its own` : ""}. Click a table to see its live rows.`;
  const synpuf = src.database.tables.some((t) => t.name === "beneficiaries"), links = decl.length + disc.length;
  const whole = rr.joins.filter((j) => j.origin !== "measured" && j.coverage === 1).length;
  $("#s-figs").innerHTML = figs([{ v: src.database.tables.length, l: "tables" }, { v: num(rows), l: "rows" },
    { v: links, l: whole === links ? "links, all resolving" : `links, ${whole} fully resolving` },
    ...(synpuf ? [{ v: "2008–2010", l: "years of claims" }] : [])]);
  const mKey = document.querySelector("#erd")?.closest(".panel")?.querySelector(".ln.m");
  if (mKey) { const show = rr.joins.some((j) => j.origin === "measured"); mKey.style.display = show ? "" : "none"; if (mKey.nextSibling) mKey.nextSibling.textContent = show ? "Added by us, measured on the data" : ""; }
  drawErd(src.database.tables, rr.joins);
  openTable((src.database.tables.find((t) => t.name === "beneficiaries") || src.database.tables[0] || {}).name);
}
function drawErd(tables, joins) {
  const svg = $("#erd"); svg.innerHTML = "";
  const W = 240, RH = 18, HEAD = 30;
  const used = {};
  for (const j of joins) for (const r of [parseRef(j.from), parseRef(j.to)]) { (used[r.t] ||= new Set()); r.cols.forEach((c) => used[r.t].add(c)); }
  const box = {};
  // Tables the fixed layout does not place are stacked in four columns below it, each under the shortest column.
  const colY = [0, 1, 2, 3].map(() => (tables.some((t) => ERD_POS[t.name]) ? 870 : 20));
  tables.forEach((t) => { const cols = [...new Set([...t.pk, ...(used[t.name] || [])])]; const h = HEAD + 8 + cols.length * RH + (t.columns > cols.length ? RH : 0);
    let p = ERD_POS[t.name];
    if (!p) { const k = colY.indexOf(Math.min(...colY)); p = [20 + k * 310, colY[k]]; colY[k] += h + 40; }
    box[t.name] = { x: p[0], y: p[1], cols, t, h }; });
  const H = Math.max(...Object.values(box).map((b) => b.y + b.h)) + 16;
  svg.setAttribute("viewBox", `0 0 1240 ${H}`); svg.style.height = `${H}px`;
  const rowY = (b, c) => b.y + HEAD + 4 + Math.max(0, b.cols.indexOf(c)) * RH + RH / 2;
  const gE = el("g", {}, svg);
  joins.forEach((j, idx) => {
    const a = parseRef(j.from), b = parseRef(j.to), A = box[a.t], B = box[b.t];
    if (!A || !B) return;
    const ya = rowY(A, a.cols[0]), yb = rowY(B, b.cols[0]);
    let d;
    if (Math.abs(A.x - B.x) < 50) { const left = A.x > 620, x = left ? A.x : A.x + W, bow = (left ? -1 : 1) * (36 + (idx % 3) * 16); d = `M${x},${ya} C${x + bow},${ya} ${x + bow},${yb} ${x},${yb}`; }
    else { const right = B.x > A.x, x0 = right ? A.x + W : A.x, x1 = right ? B.x : B.x + W, m = (x0 + x1) / 2; d = `M${x0},${ya} C${m},${ya} ${m},${yb} ${x1},${yb}`; }
    const disc = j.origin !== "measured";
    const p = el("path", { d, fill: "none", stroke: disc ? "#2779c2" : "#94a3b8", "stroke-width": 1.5, "stroke-dasharray": disc ? "" : "5 4" }, gE);
    el("title", {}, p).textContent = `${j.from} → ${j.to}\n${num(j.matched)} of ${num(j.rows)} rows resolve (${pct(j.coverage)})\n${j.origin === "declared" ? "Declared foreign key, confirmed by Discover" : j.origin === "discover" ? "Mined by ASCEND Discover" : "Measured on the data"}`;
    const end = d.trim().split(" ").pop().split(",");
    el("circle", { cx: end[0], cy: end[1], r: 3, fill: disc ? "#2779c2" : "#94a3b8" }, gE);
  });
  for (const b of Object.values(box)) {
    const g = el("g", { class: "tb", "data-t": b.t.name }, svg);
    el("rect", { class: "bx", x: b.x, y: b.y, width: W, height: b.h, rx: 8, fill: "#fff", stroke: "#e2e8f0" }, g);
    el("path", { d: `M${b.x},${b.y + HEAD} V${b.y + 8} a8,8 0 0 1 8,-8 H${b.x + W - 8} a8,8 0 0 1 8,8 V${b.y + HEAD} Z`, fill: "#eef2ff" }, g);
    el("line", { x1: b.x, x2: b.x + W, y1: b.y + HEAD, y2: b.y + HEAD, stroke: "#e2e8f0" }, g);
    const tt = el("text", { x: b.x + 12, y: b.y + 20, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, g); tt.textContent = b.t.name;
    const tr = el("text", { x: b.x + W - 12, y: b.y + 20, "font-size": 11.5, fill: "#64748b", "text-anchor": "end" }, g); tr.textContent = b.t.name.length > 18 ? num(b.t.rows) : `${num(b.t.rows)} rows`;
    b.cols.forEach((c, i) => {
      const y = b.y + HEAD + 4 + i * RH + 13, key = b.t.pk.includes(c);
      if (key) { const k = el("text", { x: b.x + 12, y, "font-size": 10, "font-weight": 700, fill: "#2779c2" }, g); k.textContent = "PK"; }
      const t = el("text", { x: b.x + 36, y, "font-size": 12, fill: key ? "#0f172a" : "#475569", "font-family": "Consolas, monospace", "font-weight": key ? 600 : 400 }, g); t.textContent = c;
    });
    if (b.t.columns > b.cols.length) { const t = el("text", { x: b.x + 36, y: b.y + HEAD + 4 + b.cols.length * RH + 13, "font-size": 11.5, fill: "#94a3b8" }, g); t.textContent = `${b.t.columns - b.cols.length} more columns`; }
    g.addEventListener("click", () => openTable(b.t.name));
  }
}
async function openTable(name) {
  $$("#erd .tb").forEach((g) => g.classList.toggle("on", g.dataset.t === name));
  const t = await get(`/api/table?name=${encodeURIComponent(name)}`);
  const cols = t.columns.map((c) => c.name);
  $("#table-view").innerHTML = `<div class="tvh"><div><h3>${esc(t.name)}</h3><p>${esc(t.comment || "")}</p></div><span class="muted">${num(t.rows)} rows · ${cols.length} columns · key ${esc(t.pk.join(" + ") || "none declared")} · latest ${t.data.length} rows, live</span></div>
    <div class="tablewrap"><table class="data"><thead><tr>${t.columns.map((c) => `<th class="${t.pk.includes(c.name) ? "k" : ""}" title="${esc(c.type)}">${esc(c.name)}</th>`).join("")}</tr></thead>
    <tbody>${t.data.map((r) => `<tr>${cols.map((c) => (r[c] == null ? `<td class="n">null</td>` : `<td title="${esc(r[c])}">${esc(r[c])}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ======================================================================= population map (canvas)
let MD = null, SM = null, mapYear = 2009, playing = false;
const METRICS = { bene: ["Beneficiaries", [219, 234, 250], [18, 49, 82], (s) => s.bene, (v) => num(v)],
  cost: ["Cost per beneficiary", [254, 232, 214], [185, 70, 28], (s) => s.cost, (v) => `$${num(Math.round(v))}`],
  conds: ["Chronic conditions each", [237, 233, 254], [91, 63, 168], (s) => s.conds, (v) => v.toFixed(2)] };
const mapData = async () => (MD ||= await get("/api/map"));
async function initTwin() {
  const md = await mapData();
  // The map's geography (map.json) is part of the built data; a package without it has no map.
  if (!md || md.error || !md.box) { $("#bmap").replaceWith(Object.assign(document.createElement("p"), { className: "empty", textContent: "This package has no map data (app/data/map.json)." })); return; }
  const cv = $("#bmap"), B = md.box, k = Math.cos(((B.s + B.n) / 2) * Math.PI / 180);
  const P = (lon, lat) => [(lon - B.w) * k, B.n - lat];
  SM = { cv, ctx: cv.getContext("2d"), view: { x: 0, y: 0, s: 1 }, W: (B.e - B.w) * k, H: B.n - B.s, P, box: B, metric: "cost", sel: null, states: [], year: mapYear, hover: null };
  SM.land = md.land.map((ring) => { const p = new Path2D(); ring.forEach(([lo, la], i) => { const [x, y] = P(lo, la); if (i) p.lineTo(x, y); else p.moveTo(x, y); }); p.closePath(); return p; });
  const fit = () => { const r = cv.getBoundingClientRect(); const s = Math.min(r.width / SM.W, r.height / SM.H) * 0.98; SM.view = { s, x: (r.width - SM.W * s) / 2, y: (r.height - SM.H * s) / 2 }; drawSM(); };
  SM.fit = fit;
  new ResizeObserver(fit).observe(cv);
  const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const zoomAt = (f, mx, my) => { const v = SM.view, ns = Math.max(v.s * 0.8, Math.min(v.s * f, 60)); SM.view = { s: ns, x: mx - (mx - v.x) * (ns / v.s), y: my - (my - v.y) * (ns / v.s) }; drawSM(); };
  cv.addEventListener("wheel", (e) => { e.preventDefault(); const [mx, my] = at(e); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, mx, my); }, { passive: false });
  let drag = null, moved = false;
  cv.addEventListener("mousedown", (e) => { drag = [e.clientX, e.clientY, SM.view.x, SM.view.y]; moved = false; });
  window.addEventListener("mouseup", () => { drag = null; cv.classList.remove("panning"); });
  window.addEventListener("mousemove", (e) => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; if (Math.abs(dx) + Math.abs(dy) > 4) moved = true; if (!moved) return; cv.classList.add("panning"); SM.view.x = drag[2] + dx; SM.view.y = drag[3] + dy; drawSM(); });
  const pick = (e) => { const [mx, my] = at(e); let best = null, bd = Infinity; for (const st of SM.drawn || []) { const d = Math.hypot(st.px - mx, st.py - my); if (d < Math.max(st.r, 7) && d < bd) { bd = d; best = st; } } return best; };
  cv.addEventListener("mousemove", (e) => { if (drag) return; const h = pick(e); if (h !== SM.hover) { SM.hover = h; cv.style.cursor = h ? "pointer" : ""; drawSM(); } });
  cv.addEventListener("click", (e) => { if (moved) return; const h = pick(e); if (h) selectState(h.code); });
  const c = () => { const r = cv.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $("#tz-in").addEventListener("click", () => zoomAt(1.5, ...c()));
  $("#tz-out").addEventListener("click", () => zoomAt(0.67, ...c()));
  $("#tz-reset").addEventListener("click", fit);
  cv.addEventListener("dblclick", fit);
  $("#t-year").addEventListener("input", () => setYear(Number($("#t-year").value)));
  $("#t-play").addEventListener("click", play);
  $$("#t-metric button").forEach((b) => b.addEventListener("click", () => { SM.metric = b.dataset.m; $$("#t-metric button").forEach((x) => x.classList.toggle("on", x === b)); drawSM(); }));
  await setYear(mapYear);
  const top = SM.states.slice().sort((a, b) => b.bene - a.bene)[0];
  if (top) selectState(top.code);
}
async function loadStates(y) { const r = await get(`/api/states?year=${y}`); SM.states = r.states; SM.year = y; }
async function setYear(y) { mapYear = y; $("#t-year").value = y; $("#t-clock").textContent = y; await loadStates(y); drawSM(); renderTitle(); if (SM.sel) selectState(SM.sel, true); }
function renderTitle() {
  const tot = SM.states.reduce((s, x) => s + x.bene, 0), drawn = SM.states.filter((x) => x.lat != null && x.lon >= SM.box.w && x.lon <= SM.box.e && x.lat >= SM.box.s && x.lat <= SM.box.n);
  const out = SM.states.filter((x) => !drawn.includes(x));
  $("#t-sub").textContent = "Where the synthetic beneficiaries live, by SSA state code. Bubble size is the number of beneficiaries; colour is the metric you pick. Replay 2008 to 2010. Click a state for its detail.";
  $("#t-figs").innerHTML = figs([{ v: num(tot), l: `beneficiaries in ${SM.year}` }, { v: SM.states.length, l: "states and territories" }, { v: `$${num(Math.round(SM.states.reduce((s, x) => s + x.cost * x.bene, 0) / Math.max(1, tot)))}`, l: "average cost each" }, { v: SM.states.reduce((s, x) => s + x.deaths, 0), l: `deaths in ${SM.year}`, cls: "alert" }]);
  $("#t-state").innerHTML = `In <b>${SM.year}</b>: <b>${num(tot)}</b> beneficiaries across <b>${SM.states.length}</b> states and territories.${out.length ? ` Not drawn on the map: ${out.map((x) => `${esc(x.abbr)} (${num(x.bene)})`).join(", ")}.` : ""}`;
}
function drawSM() {
  if (!SM) return;
  const { cv, ctx, view: v } = SM, r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, r.width, r.height);
  ctx.fillStyle = "#d9ecfb"; ctx.fillRect(0, 0, r.width, r.height);
  ctx.save(); ctx.translate(v.x, v.y); ctx.scale(v.s, v.s);
  ctx.fillStyle = "#f8fafc"; ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 0.7 / v.s;
  for (const p of SM.land) { ctx.fill(p); ctx.stroke(p); }
  ctx.restore();
  const [name, c0, c1, val, fmtv] = METRICS[SM.metric];
  const list = SM.states.filter((s) => s.lat != null && s.lon >= SM.box.w && s.lon <= SM.box.e && s.lat >= SM.box.s && s.lat <= SM.box.n);
  const vals = list.map(val), lo = Math.min(...vals), hi = Math.max(...vals), maxBene = Math.max(...list.map((s) => s.bene));
  const col = (x, a) => { const t = hi > lo ? (x - lo) / (hi - lo) : 0.5; return `rgba(${c0.map((c, i) => Math.round(c + (c1[i] - c) * t)).join(",")},${a})`; };
  SM.drawn = [];
  for (const st of list.slice().sort((a, b) => b.bene - a.bene)) {
    const [wx, wy] = SM.P(st.lon, st.lat), px = wx * v.s + v.x, py = wy * v.s + v.y, rad = Math.max(5, Math.sqrt(st.bene / maxBene) * Math.min(34, 9 + v.s * 0.9));
    SM.drawn.push({ ...st, px, py, r: rad });
    ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fillStyle = col(val(st), 0.86); ctx.fill();
    const on = SM.sel === st.code, hov = SM.hover && SM.hover.code === st.code;
    ctx.lineWidth = on ? 3 : hov ? 2 : 1; ctx.strokeStyle = on ? "#123152" : "#ffffff"; ctx.stroke();
    if (rad >= 11 || on || hov) { ctx.font = "700 11px Inter, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#0f172a"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(248,250,252,0.85)"; ctx.strokeText(st.abbr, px, py + 4); ctx.fillText(st.abbr, px, py + 4); }
  }
  ctx.textAlign = "start";
  if (SM.hover) { const h = SM.hover, text = `${h.name} · ${num(h.bene)} beneficiaries · $${num(Math.round(h.cost))} each`; ctx.font = "600 12px Inter, sans-serif"; const w = ctx.measureText(text).width; const x = Math.min(r.width - w - 16, h.px + 12), y = Math.max(24, h.py - 14); ctx.fillStyle = "rgba(12,32,56,0.95)"; ctx.beginPath(); ctx.roundRect(x - 6, y - 14, w + 12, 24, 6); ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillText(text, x, y + 2); }
  $("#t-key").innerHTML = `<span>${esc(name)}</span><i class="grad" style="background:linear-gradient(90deg,rgb(${c0}),rgb(${c1}))"></i><span>${fmtv(lo)}</span><span>–</span><span>${fmtv(hi)}</span>`;
}
function play() {
  playing = !playing;
  $("#t-play").innerHTML = playing ? `<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>`;
  if (!playing) return;
  let y = mapYear >= 2010 ? 2008 : mapYear;
  const step = async () => { if (!playing) return; await setYear(y); if (y >= 2010) { playing = false; play(); playing = false; return; } y++; setTimeout(step, 1100); };
  step();
}
async function selectState(code, quiet) {
  SM.sel = Number(code); if (!quiet) drawSM();
  const a = await get(`/api/state?code=${code}&year=${SM.year}`);
  if (a.error) return;
  const cmax = Math.max(1, ...a.conditions.map((c) => c.n));
  $("#asset").innerHTML = `<div class="ah"><h2>${esc(a.name)}</h2><p>SSA state code ${a.code} · ${SM.year} · ${pct(a.share)} of all beneficiaries</p></div>
    <div class="mini"><div><span>Beneficiaries</span><b>${num(a.bene)}</b></div><div><span>Cost each</span><b>$${num(Math.round(a.cost))}</b></div><div><span>Conditions each</span><b>${a.conds.toFixed(1)}</b></div><div><span>ESRD</span><b>${pct(a.esrd)}</b></div>
      <div><span>Inpatient stays</span><b>${num(a.inpatient?.n)}</b></div><div><span>Avg stay payment</span><b>${a.inpatient?.avg != null ? "$" + num(Math.round(a.inpatient.avg)) : "–"}</b></div><div><span>Drug fills</span><b>${num(a.rx?.n)}</b></div><div><span>Deaths</span><b>${num(a.deaths)}</b></div></div>
    ${a.conditions.length ? `<h3>Most common chronic conditions</h3>${a.conditions.map((c) => `<div class="row" style="grid-template-columns:1fr 70px"><span>${esc(c.name)}<span class="barline"><i style="width:${Math.round((100 * c.n) / cmax)}%"></i></span></span><span><b>${num(c.n)}</b></span></div>`).join("")}` : ""}
    ${a.drgs.length ? `<h3>Most common inpatient DRGs</h3>${a.drgs.map((d) => `<div class="row"><span><b>DRG ${esc(d.drg_code)}</b></span><span>${num(d.n)} stays · avg $${num(Math.round(d.avg))}</span></div>`).join("")}` : ""}
    <div class="acts"><button class="btn" id="a-graph">Knowledge graph</button><button class="btn primary" id="a-ask">Ask about ${esc(a.name)}</button></div>`;
  $("#a-graph").addEventListener("click", () => openGraph(`state:${a.code}`));
  $("#a-ask").addEventListener("click", () => { go("ask"); askQ(`Give me the picture for ${a.name} (SSA state code ${a.code}) in ${SM.year}: how many beneficiaries, cost per beneficiary against the national average, the chronic conditions that drive it, and the most common inpatient DRGs.`); });
}
function line(svg, vals, { ref = null, max = null, color }) {
  const W = 340, H = 70, n = vals.length; svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = "";
  const m = max ?? Math.max(...vals.filter((v) => v != null)) ?? 1, Y = (v) => H - 6 - (v / (m || 1)) * (H - 12), X = (i) => (i / Math.max(1, n - 1)) * (W - 4) + 2;
  if (ref != null) el("line", { x1: 0, x2: W, y1: Y(ref), y2: Y(ref), stroke: "#d9673f", "stroke-dasharray": "4 4", "stroke-width": 1 }, svg);
  let d = "", pen = false;
  vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
  el("path", { d, fill: "none", stroke: color, "stroke-width": 1.8 }, svg);
}

// ======================================================================= process & what-if
let PR = null, PS = null, SIM = { from: null, to: null, cut: 50 }, PM = null, mode = "freq";
async function initProcess() {
  if (!LB.activities || !Object.keys(LB.activities).length) LB = await get("/api/labels");
  const r = await get("/api/processes"); PR = r.processes;
  $("#p-list").innerHTML = PR.map((p) => `<button data-t="${esc(p.type)}">${esc(procName(p.type))}<small>${num(p.cases)}</small></button>`).join("");
  $$("#p-list button").forEach((b) => b.addEventListener("click", () => openProcess(b.dataset.t)));
  $$("#p-mode button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; $$("#p-mode button").forEach((x) => x.classList.toggle("on", x === b)); drawMap(); }));
  $("#p-var").addEventListener("input", () => { buildModel(); drawMap(); renderSim(); });
  $("#p-play").addEventListener("click", toggleReplay);
  initMapZoom();
  if (PR.length) await openProcess((PR.find((p) => p.type === LB.default_process) || PR[0]).type);
}
async function openProcessView(type) { if (!loaded.process) { loaded.process = true; go("process"); await initProcess(); } else go("process"); openProcess(type); }
async function openProcess(type) {
  stopReplay();
  $$("#p-list button").forEach((b) => b.classList.toggle("on", b.dataset.t === type));
  PS = await get(`/api/process?type=${encodeURIComponent(type)}`);
  // Variants from Discover's cases: the order of activities, repeats of one step collapsed.
  const byVar = new Map();
  for (const c of PS.cases_list) {
    const seq = []; for (const [a] of c.ev) if (seq[seq.length - 1] !== a) seq.push(a);
    const k = seq.join("›"); (byVar.get(k) || byVar.set(k, { seq, cases: [] }).get(k)).cases.push(c);
  }
  PS.vars = [...byVar.values()].sort((a, b) => b.cases.length - a.cases.length);
  const slider = $("#p-var"); slider.max = PS.vars.length; slider.value = PS.vars.length; // every path by default
  SIM = { from: null, to: null, cut: 50 };
  buildModel();
  // Default selection: of the steps most cases go through, the one that holds the most waiting.
  // (A step only a minority takes, such as a cancellation years later, is not the workflow.)
  // A repeat of one activity (a monthly report after the last) is not a step between two activities.
  const steps = [...PM.edges.values()].filter((e) => e.from !== "▶" && e.to !== "■" && e.from !== e.to);
  const worst = steps.filter((e) => e.cases >= PM.cases.length / 2).sort((a, b) => b.totalWait - a.totalWait)[0]
    || steps.sort((a, b) => b.cases - a.cases)[0];
  if (worst) { SIM.from = worst.from; SIM.to = worst.to; }
  const cyc = PS.cases_list.map((c) => c.ev[c.ev.length - 1][1] - c.ev[0][1]).filter((x) => x > 0);
  const p = LB.processes[type] || {};
  $("#p-title").textContent = procName(type);
  $("#p-sub").textContent = `${p.purpose ? p.purpose.replace(/\.$/, "") + ". " : ""}${PS.by === "built" && false ? `Built from the database's own event dates, one case per ${PS.grain || "record"}.` : "Mined by Discover from the database's own timestamps, with no process model given to it."}${PS.sampled ? ` Map and what-if drawn from a sample of ${num(PS.cases_list.length)} of ${num(PS.sampled)} cases.` : ""}`;
  $("#p-figs").innerHTML = figs([{ v: num(PS.cases), l: "cases" }, { v: dur(median(cyc)), l: "median cycle" }, { v: dur(quant(cyc, 0.9)), l: "slowest 10% take" }]);
  drawMap(); renderSim();
}
function buildModel() {
  const k = Number($("#p-var").value);
  const vars = PS.vars.slice(0, k);
  const cases = vars.flatMap((v) => v.cases);
  $("#p-var-l").textContent = `${k} of ${PS.vars.length} · ${pct(cases.length / PS.cases_list.length)} of cases`;
  const acts = new Map(), edges = new Map();
  const edge = (f, t) => { const key = `${f}|${t}`; return edges.get(key) || edges.set(key, { from: f, to: t, n: 0, cases: 0, waits: [], totalWait: 0 }).get(key); };
  for (const c of cases) {
    const ev = c.ev;
    edge("▶", ev[0][0]).n++;
    const seen = new Set();
    ev.forEach(([a], i) => { acts.set(a, (acts.get(a) || 0) + 1); if (i) { const e = edge(ev[i - 1][0], a); e.n++; if (!seen.has(e)) { seen.add(e); e.cases++; } const w = ev[i][1] - ev[i - 1][1]; e.waits.push(w); e.totalWait += w; } });
    edge(ev[ev.length - 1][0], "■").n++;
  }
  for (const e of edges.values()) e.med = median(e.waits);
  PM = { cases, acts, edges };
}
function drawMap() {
  const svg = $("#pmap"); svg.innerHTML = "";
  const g = new dagre.graphlib.Graph(); g.setGraph({ rankdir: "TB", nodesep: 46, ranksep: 58, marginx: 30, marginy: 24 }); g.setDefaultEdgeLabel(() => ({}));
  g.setNode("▶", { width: 22, height: 22 }); g.setNode("■", { width: 22, height: 22 });
  for (const a of PM.acts.keys()) g.setNode(a, { width: 214, height: 46 });
  for (const e of PM.edges.values()) if (e.from !== e.to) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const W = g.graph().width, H = g.graph().height;
  // Keep the view while only the selection changes; fit again for a new process, path count or mode.
  const key = `${PS.type}|${$("#p-var").value}|${mode}`;
  PZ.W = W; PZ.H = H; PZ.start = g.node("▶"); PZ.focus = (SIM.from && g.node(SIM.from)) || PZ.start;
  if (PZ.key !== key) { PZ.key = key; openView(); } else setVB();
  const defs = el("defs", {}, svg);
  for (const [id, c] of [["ah", "#94a3b8"], ["ahr", "#d9673f"], ["ahb", "#2779c2"]]) { const m = el("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: "userSpaceOnUse", orient: "auto" }, defs); el("path", { d: "M0,0 L10,5 L0,10 z", fill: c }, m); }
  const maxN = Math.max(...[...PM.edges.values()].map((e) => e.n)), maxW = Math.max(1, ...[...PM.edges.values()].map((e) => e.med || 0));
  PM.paths = new Map();
  const gE = el("g", {}, svg), gL = el("g", {}, svg);
  for (const e of PM.edges.values()) {
    if (e.from === e.to) continue;
    const pts = g.edge(e.from, e.to)?.points; if (!pts) continue;
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) { const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }; d += ` Q${pts[i].x},${pts[i].y} ${m.x},${m.y}`; }
    d += ` L${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
    const sel = e.from === SIM.from && e.to === SIM.to, heat = (e.med || 0) / maxW;
    const color = sel ? "#2779c2" : mode === "wait" && e.from !== "▶" && e.to !== "■" ? `rgb(${Math.round(190 + 39 * heat)},${Math.round(196 - 144 * heat)},${Math.round(208 - 177 * heat)})` : "#94a3b8";
    const p = el("path", { class: "tr", d, fill: "none", stroke: color, "stroke-width": 1.4 + (9 * e.n) / maxN, "stroke-linecap": "round", "marker-end": `url(#${sel ? "ahb" : mode === "wait" && heat > 0.5 ? "ahr" : "ah"})`, opacity: sel ? 1 : e.n >= maxN * 0.02 ? 0.85 : 0.3 }, gE);
    el("title", {}, p).textContent = `${actName(e.from)} → ${actName(e.to)}\n${num(e.n)} times · median wait ${e.waits.length ? dur(e.med) : "–"}\nClick for a what-if on this step`;
    if (e.from !== "▶" && e.to !== "■") p.addEventListener("click", () => { SIM.from = e.from; SIM.to = e.to; drawMap(); renderSim(); });
    PM.paths.set(`${e.from}|${e.to}`, p);
    if (e.from !== "▶" && e.to !== "■" && e.n >= maxN * 0.03) {
      const L = p.getTotalLength(), pt = p.getPointAtLength(L / 2);
      const t = el("text", { x: pt.x + 8, y: pt.y + 4, "font-size": 12, "font-weight": sel ? 700 : 500, fill: sel ? "#2779c2" : mode === "wait" && heat > 0.5 ? "#b5502c" : "#475569", "paint-order": "stroke", stroke: "#f8fafc", "stroke-width": 4 }, gL);
      t.textContent = mode === "wait" ? dur(e.med) : num(e.n);
    }
  }
  for (const id of ["▶", "■"]) { const n = g.node(id); el("circle", { cx: n.x, cy: n.y, r: 10, fill: id === "▶" ? "#0f172a" : "#fff", stroke: "#0f172a", "stroke-width": 2 }, svg); }
  const maxA = Math.max(...PM.acts.values());
  for (const [a, n] of PM.acts) {
    const p = g.node(a), x = p.x - 107, y = p.y - 23;
    const grp = el("g", { class: "act" }, svg);
    el("rect", { x, y, width: 214, height: 46, rx: 8, fill: "#fff", stroke: a === SIM.from || a === SIM.to ? "#2779c2" : "#cbd5e1", "stroke-width": a === SIM.from || a === SIM.to ? 1.8 : 1 }, grp);
    el("rect", { x, y: y + 42, width: Math.max(4, (214 * n) / maxA), height: 4, fill: "#2779c2", opacity: 0.85, rx: 2 }, grp);
    const t = el("text", { x: x + 12, y: y + 19, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, grp); const nm = actName(a); t.textContent = nm.length > 28 ? nm.slice(0, 27) + "…" : nm;
    const s = el("text", { x: x + 12, y: y + 35, "font-size": 11.5, fill: "#64748b" }, grp); s.textContent = `${num(n)} events`;
    el("title", {}, grp).textContent = `${nm}\n${a}\nClick to see these assets on the estate map`;
    grp.addEventListener("click", () => twinFor((c) => c.ev.some(([x2]) => x2 === a), nm));
  }
  PM.tokens = el("g", {}, svg);
}
// Zoom and pan for the process map: the SVG fills its panel and the viewBox moves.
const PZ = { key: null, W: 1, H: 1, vb: [0, 0, 1, 1], drag: null, moved: false };
function setVB() { $("#pmap").setAttribute("viewBox", PZ.vb.map((v) => v.toFixed(1)).join(" ")); }
function fitMap() {
  const r = $(".pmap").getBoundingClientRect();
  if (!r.width || !r.height) return; // hidden view: refit when it is shown again
  const ar = r.width / r.height;
  let w = PZ.W, h = PZ.H;
  if (w / h > ar) h = w / ar; else w = h * ar; // the whole map, centred, at the panel's shape
  PZ.vb = [(PZ.W - w) / 2, (PZ.H - h) / 2, w, h]; setVB();
}
// A large map opens readable, on the step the what-if has selected; Fit shows all of it.
const FIT_IF_SCALE = 0.55, OPEN_SCALE = 0.75; // fit when the whole map reads at 55% or more
function openView() {
  const r = $(".pmap").getBoundingClientRect();
  if (!r.width || !r.height) return;
  if (Math.min(r.width / PZ.W, r.height / PZ.H) >= FIT_IF_SCALE || !PZ.focus) return fitMap();
  const w = r.width / OPEN_SCALE, h = r.height / OPEN_SCALE;
  const f = PZ.focus;
  PZ.vb = [Math.max(0, Math.min(PZ.W - w, f.x - w / 2)), Math.max(-20, Math.min(PZ.H - h, f.y - h / 3)), w, h]; setVB();
}
function zoomMap(f, cx, cy) {
  const [x, y, w, h] = PZ.vb, r = $(".pmap").getBoundingClientRect();
  const max = Math.max(PZ.W, PZ.H) * 1.6, min = Math.min(max, r.width / 2.2);
  const nw = Math.min(max, Math.max(min, w * f)), k = nw / w;
  cx ??= x + w / 2; cy ??= y + h / 2;
  PZ.vb = [cx - (cx - x) * k, cy - (cy - y) * k, nw, h * k]; setVB();
}
function initMapZoom() {
  const svg = $("#pmap");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const toMap = (e) => { const r = svg.getBoundingClientRect(), [x, y, w, h] = PZ.vb; return [x + ((e.clientX - r.left) / r.width) * w, y + ((e.clientY - r.top) / r.height) * h]; };
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const [cx, cy] = toMap(e); zoomMap(e.deltaY < 0 ? 0.82 : 1.22, cx, cy); }, { passive: false });
  svg.addEventListener("mousedown", (e) => { PZ.drag = [e.clientX, e.clientY, ...PZ.vb]; PZ.moved = false; });
  window.addEventListener("mousemove", (e) => {
    if (!PZ.drag) return;
    const [sx, sy, x, y, w, h] = PZ.drag, r = svg.getBoundingClientRect(), dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) PZ.moved = true;
    if (!PZ.moved) return;
    const s = Math.max(w / r.width, h / r.height); // meet: one screen pixel is this many map units
    PZ.vb = [x - dx * s, y - dy * s, w, h]; setVB(); svg.classList.add("panning");
  });
  window.addEventListener("mouseup", () => { PZ.drag = null; svg.classList.remove("panning"); });
  svg.addEventListener("click", (e) => { if (PZ.moved) { e.stopPropagation(); e.preventDefault(); PZ.moved = false; } }, true); // a drag is not a click
  $("#pz-in").addEventListener("click", () => zoomMap(0.75));
  $("#pz-out").addEventListener("click", () => zoomMap(1.33));
  $("#pz-fit").addEventListener("click", fitMap);
  new ResizeObserver(() => { if (PZ.key) fitMap(); }).observe($(".pmap"));
}
// What-if: shorten the wait on one step for every case that takes it, recompute cycle times.
function simulate() {
  const before = [], after = [];
  let affected = 0, saved = 0;
  for (const c of PM.cases) {
    const ev = c.ev, span = ev[ev.length - 1][1] - ev[0][1];
    let cut = 0;
    for (let i = 1; i < ev.length; i++) if (ev[i - 1][0] === SIM.from && ev[i][0] === SIM.to) cut += (ev[i][1] - ev[i - 1][1]) * SIM.cut / 100;
    if (cut > 0) affected++;
    saved += cut; before.push(span); after.push(span - cut);
  }
  return { before, after, affected, saved };
}
function renderSim() {
  const box = $("#sim");
  if (!SIM.from) { box.innerHTML = `<h3>What-if</h3><p class="muted">Click a step on the map to see what shortening it would do.</p>`; return; }
  const e = PM.edges.get(`${SIM.from}|${SIM.to}`);
  const s = simulate();
  const mb = median(s.before), ma = median(s.after), pb = quant(s.before, 0.9), pa = quant(s.after, 0.9);
  const totalWait = [...PM.edges.values()].reduce((a, x) => a + x.totalWait, 0);
  box.innerHTML = `<h3>What-if</h3>
    <div class="simsel"><b>${esc(actName(SIM.from))} → ${esc(actName(SIM.to))}</b><span>${num(e?.n || 0)} times · median wait ${dur(e?.med || 0)} · ${pct((e?.totalWait || 0) / Math.max(1, totalWait))} of all waiting</span></div>
    <div class="slider"><label for="sim-cut"><span>Shorten this wait by</span><b>${SIM.cut}%</b></label><input type="range" id="sim-cut" min="0" max="90" step="5" value="${SIM.cut}"></div>
    <div class="big">${mb > ma ? "−" : ""}${dur(Math.abs(mb - ma))}</div><div class="muted">off the median ${esc(procName(PS.type).toLowerCase())} cycle</div>
    <div class="cmp"><span></span><span class="muted" style="font-size:12px">now</span><span class="muted" style="font-size:12px">with change</span>
      <span>Median cycle</span><b>${dur(mb)}</b><b class="after">${dur(ma)}</b>
      <span>Slowest 10% take</span><b>${dur(pb)}</b><b class="after">${dur(pa)}</b>
      <span>Cases affected</span><b>${num(s.affected)}</b><b class="after">${pct(s.affected / Math.max(1, s.before.length))}</b>
      <span>Waiting removed</span><b></b><b class="after">${num(Math.round(s.saved / (365.25 * DAY)))} yr</b></div>
    <h3>Cycle time distribution</h3><div class="hist"><svg id="sim-hist"></svg></div>
    <div class="key" style="margin-top:4px"><i class="sw" style="background:#cbd5e1"></i>now<i class="sw" style="background:#2779c2"></i>with change</div>
`;
  $("#sim-cut").addEventListener("input", (ev) => { SIM.cut = Number(ev.target.value); renderSim(); });
  hist($("#sim-hist"), s.before, s.after);
}
function hist(svg, b, a) {
  const W = 340, H = 130, B = 18, bins = 24;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.innerHTML = "";
  const lo = Math.log10(Math.max(DAY, Math.min(...b, ...a.filter((x) => x > 0)))), hi = Math.log10(Math.max(...b));
  const count = (arr) => { const c = new Array(bins).fill(0); for (const x of arr) { if (x <= 0) continue; const i = Math.min(bins - 1, Math.max(0, Math.floor(((Math.log10(x) - lo) / (hi - lo || 1)) * bins))); c[i]++; } return c; };
  const cb = count(b), ca = count(a), max = Math.max(...cb, ...ca), bw = W / bins;
  cb.forEach((n, i) => el("rect", { x: i * bw + 1, y: H - B - (n / max) * (H - B - 4), width: bw - 2, height: (n / max) * (H - B - 4), fill: "#cbd5e1" }, svg));
  el("path", { d: ca.map((n, i) => `${i ? "L" : "M"}${i * bw + bw / 2},${H - B - (n / max) * (H - B - 4)}`).join(""), fill: "none", stroke: "#2779c2", "stroke-width": 2 }, svg);
  for (const f of [0, 0.5, 1]) { const t = el("text", { x: Math.min(W - 2, Math.max(2, f * W)), y: H - 4, "font-size": 10.5, fill: "#64748b", "text-anchor": f === 0 ? "start" : f === 1 ? "end" : "middle" }, svg); t.textContent = dur(10 ** (lo + f * (hi - lo))); }
}
// Replay: every case moves along the map in real time order; with a change, the shortened step plays faster.
let RP = null;
function stopReplay() { if (RP) { RP.on = false; RP = null; } $("#p-play").innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>`; if (PM?.tokens) PM.tokens.innerHTML = ""; }
function toggleReplay() {
  if (RP) return stopReplay();
  const cases = PM.cases.map((c) => { let cut = 0; return c.ev.map(([a, t], i) => { if (i && c.ev[i - 1][0] === SIM.from && a === SIM.to) cut += (t - c.ev[i - 1][1]) * SIM.cut / 100; return [a, t - cut]; }); });
  const t0 = Math.min(...cases.map((e) => e[0][1])), t1 = Math.max(...cases.map((e) => e[e.length - 1][1]));
  RP = { on: true, t: t0, last: performance.now() };
  $("#p-play").innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>`;
  const lens = new Map([...PM.paths].map(([k, p]) => [k, p.getTotalLength()]));
  const frame = (now) => {
    if (!RP || !RP.on) return;
    RP.t += ((now - RP.last) / 1000) * ((t1 - t0) / 40); RP.last = now;
    if (RP.t >= t1) { stopReplay(); return; }
    const g = PM.tokens; g.innerHTML = ""; let open = 0, done = 0;
    for (const ev of cases) {
      if (RP.t < ev[0][1]) continue;
      if (RP.t >= ev[ev.length - 1][1]) { done++; continue; }
      open++;
      let i = 0; while (i < ev.length - 1 && ev[i + 1][1] <= RP.t) i++;
      const key = `${ev[i][0]}|${ev[i + 1][0]}`, p = PM.paths.get(key); if (!p) continue;
      const f = Math.min(1, (RP.t - ev[i][1]) / Math.max(1, ev[i + 1][1] - ev[i][1])), pt = p.getPointAtLength(f * lens.get(key));
      el("circle", { cx: pt.x, cy: pt.y, r: 4, fill: ev[i][0] === SIM.from && ev[i + 1][0] === SIM.to ? "#2779c2" : "#0f172a", "fill-opacity": 0.55 }, g);
    }
    $("#p-prog").style.width = `${((RP.t - t0) / (t1 - t0)) * 100}%`;
    $("#p-clock").textContent = new Date(RP.t).toISOString().slice(0, 7);
    $("#p-wip").textContent = `${num(open)} in progress · ${num(done)} complete${SIM.cut ? ` · with ${SIM.cut}% shorter wait` : ""}`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ======================================================================= rules
async function initRules() {
  const r = await get("/api/rules");
  // Business rules (the order and course of events) lead; column-level dependencies are folded away.
  let showAll = false;
  const all = r.rules, business = all.filter((x) => x.level === "business");
  const dq = business.filter((x) => x.violations > 0).sort((a, b) => b.violations - a.violations);
  $("#dq").innerHTML = dq.length ? `<div class="ph"><h3>Data quality: ${num(dq.reduce((a, x) => a + x.violations, 0))} records break a rule the rest of the data follows</h3></div>
    ${dq.map((x) => `<div class="rule dqr"><div class="t">${esc(x.text)}</div><div class="n"><b>${num(x.violations)}</b> record${x.violations > 1 ? "s" : ""} · <span class="code">${esc((x.tables || [])[0] || "")}</span></div></div>`).join("")}` : "";
  $("#dq").hidden = !dq.length;
  $("#r-sub").textContent = `Rules that hold in the data. None of them is declared in the database.`;
  $("#r-figs").innerHTML = figs([{ v: business.length, l: "business rules" }, { v: all.length - business.length, l: "column-level rules" }]);
  const draw = () => {
    const f = $("#r-q").value.toLowerCase();
    const groups = {};
    for (const x of showAll ? all : business) { const t = (x.tables || [])[0] || "other"; (groups[t] ||= []).push(x); }
    $("#r-list").innerHTML = Object.entries(groups).sort((a, b) => b[1].length - a[1].length).map(([t, list]) => {
      const vis = list.filter((x) => !f || `${x.text} ${t} ${(x.columns || []).join(" ")}`.toLowerCase().includes(f));
      if (!vis.length) return "";
      return `<div class="rg"><h3>${esc(t)}<small>${vis.length} rule${vis.length > 1 ? "s" : ""}</small></h3>${vis.map((x) =>
        `<div class="rule"><div class="t">${esc(x.text)}</div><div class="c">${(x.columns || []).map((c) => `<span class="code">${esc(c)}</span>`).join(" ")}${x.violations ? ` <span class="m">· ${num(x.violations)} ${x.violations > 1 ? "records break" : "record breaks"} it</span>` : ""}</div></div>`).join("")}</div>`;
    }).join("") + `<button class="btn" id="r-all">${showAll ? "Show business rules only" : `Show the ${all.length - business.length} column-level rules too`}</button>`;
    $("#r-all").onclick = () => { showAll = !showAll; draw(); };
  };
  $("#r-q").addEventListener("input", draw);
  draw();
}

// ======================================================================= context graph (live, WebGL)
const KIND = { table: ["#7a93ad", "Table"], column: ["#5b6b7b", "Column"], condition: ["#e87ba4", "Chronic condition"], drg: ["#eb6834", "DRG"], diagnosis: ["#eda100", "Diagnosis (ICD-9)"],
  service: ["#1baf7a", "Procedure (HCPCS)"], drug: ["#9085e9", "Drug (NDC)"], state: ["#94a3b8", "State"], process: ["#4ea3e6", "Process"], rule: ["#7ed957", "Rule"], dataset: ["#ffffff", "Dataset"],
  provider: ["#14b8a6", "Provider"], physician: ["#a3b83a", "Physician (NPI)"], beneficiary: ["#f5c542", "Beneficiary"], concept: ["#c4b5fd", "Concept"] };
let GX = null;
// Hover label on the navy stage: a navy chip with white text (sigma draws a white one by default).
function drawHover(ctx, d, st) {
  const size = st.labelSize, label = d.label; if (!label) return;
  ctx.font = `600 ${size}px Inter, Segoe UI, sans-serif`;
  const w = ctx.measureText(label).width, x = d.x + d.size + 6, y = d.y;
  ctx.fillStyle = "rgba(12,32,56,0.95)"; ctx.strokeStyle = "rgba(134,194,241,0.6)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x - 6, y - size / 2 - 6, w + 12, size + 12, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ffffff"; ctx.fillText(label, x, y + size / 3);
  ctx.beginPath(); ctx.arc(d.x, d.y, d.size + 2, 0, Math.PI * 2); ctx.strokeStyle = "#86c2f1"; ctx.lineWidth = 2; ctx.stroke();
}
async function initGraph() {
  const data = await get("/api/graph/full");
  if (!data.nodes) { $("#g-sub").textContent = "This package has no knowledge graph."; return; }
  const { Graph, Sigma, FA2Layout, forceAtlas2 } = window.GraphStack;
  // Kinds the demo has no colour for (Discover's own graph: Table, Rule, ProcessStep, ...) get one from a fixed palette.
  const PALETTE = ["#7a93ad", "#7ed957", "#4ea3e6", "#eda100", "#e87ba4", "#9085e9", "#14b8a6", "#eb6834", "#a3b83a", "#f5c542", "#c4b5fd", "#94a3b8", "#1baf7a", "#5b6b7b"];
  let pi = 0;
  for (const k of [...new Set(data.nodes.map((n) => n.k))].sort()) if (!KIND[k]) KIND[k] = [PALETTE[pi++ % PALETTE.length], human(k).replace(/^./, (c) => c.toUpperCase())];
  const G = new Graph({ type: "undirected" });
  // Start from the settled layout as built (build/layout.js). The live layout is off until someone turns it on or drags a node.
  for (const n of data.nodes) G.addNode(n.id, { x: n.x, y: n.y, size: Math.min(16, 2.2 + Math.sqrt(n.d) * 1.15), color: (KIND[n.k] || ["#888"])[0], label: n.l, kind: n.k, props: n.p || {} });
  for (const [s, t, type, via] of data.edges) { const a = data.nodes[s].id, b = data.nodes[t].id; if (!G.hasEdge(a, b)) G.addEdge(a, b, { type: "line", rel: type, via, size: 0.7, color: "rgba(134,194,241,0.26)" }); }
  const counts = {}; G.forEachNode((_, a) => (counts[a.kind] = (counts[a.kind] || 0) + 1));
  $("#g-sub").textContent = OV && OV.package && OV.package.graph === "discover"
    ? `${num(G.order)} nodes and ${num(G.size)} relationships in Discover's own knowledge graph. The legend counts each kind.`
    : `${num(G.order)} nodes and ${num(G.size)} relationships: the tables and their key columns, the chronic conditions, DRGs, diagnoses, procedures and drugs in the claims, the states, Discover\'s processes and the rules that hold in the data.`;
  const hiddenKinds = new Set();
  $("#g-kinds").innerHTML = Object.entries(KIND).filter(([k]) => counts[k]).map(([k, [c, n]]) => `<button data-k="${k}"><i style="background:${c}"></i>${n}<span>${num(counts[k])}</span></button>`).join("") + `<button id="g-live"><i style="background:#4ea3e6"></i>Live layout<span>off</span></button>`;
  const st = { hover: null, sel: null, nb: new Set() };
  const R = new Sigma(G, $("#gcanvas"), {
    labelColor: { color: "#e8f2fc" }, labelSize: 12, labelFont: "Inter, Segoe UI, sans-serif", labelWeight: "500", labelRenderedSizeThreshold: 9,
    defaultEdgeColor: "rgba(134,194,241,0.26)", zIndex: true, allowInvalidContainer: true, hoverRenderer: drawHover, minCameraRatio: 0.03, maxCameraRatio: 4,
    nodeReducer: (n, a) => {
      const r = { ...a };
      if (hiddenKinds.has(a.kind)) { r.hidden = true; return r; }
      const focus = st.hover || st.sel;
      if (focus) {
        if (n === focus) { r.highlighted = true; r.zIndex = 2; r.size = a.size * 1.5; r.forceLabel = true; }
        else if (st.nb.has(n)) { r.zIndex = 1; r.forceLabel = st.nb.size < 40; }
        else { r.color = "#24527f"; r.size = Math.max(1.5, a.size * 0.55); r.label = ""; r.zIndex = 0; } // background: small and faint
      }
      return r;
    },
    edgeReducer: (e, a) => {
      const r = { ...a }, focus = st.hover || st.sel;
      const [s, t] = G.extremities(e);
      if (hiddenKinds.has(G.getNodeAttribute(s, "kind")) || hiddenKinds.has(G.getNodeAttribute(t, "kind"))) { r.hidden = true; return r; }
      if (focus) { if (s === focus || t === focus) { r.color = "#b7dbf7"; r.size = 1.4; r.zIndex = 1; } else r.hidden = true; } // the renderer ignores alpha, so unrelated links are hidden, not faded
      return r;
    },
  });
  const setFocus = (n) => { st.nb = n ? new Set(G.neighbors(n)) : new Set(); R.refresh(); };
  R.on("enterNode", ({ node }) => { st.hover = node; setFocus(node); });
  R.on("leaveNode", () => { st.hover = null; setFocus(st.sel); });
  R.on("clickNode", ({ node }) => selectNode(node));
  R.on("clickStage", () => { st.sel = null; $("#g-node").hidden = true; setFocus(null); });
  // Live layout in a web worker, and node dragging that re-flows the graph.
  const settings = { ...forceAtlas2.inferSettings(G), barnesHutOptimize: true, linLogMode: false, gravity: 1, scalingRatio: 10, slowDown: 4 };
  const layout = new FA2Layout(G, { settings });
  let stopT = null;
  const run = (ms) => { layout.start(); $("#g-live span").textContent = "on"; clearTimeout(stopT); stopT = setTimeout(() => { layout.stop(); $("#g-live span").textContent = "off"; }, ms); };
  let dragged = null;
  R.on("downNode", (e) => { dragged = e.node; G.setNodeAttribute(dragged, "fixed", true); if (!layout.isRunning()) run(4000); });
  R.getMouseCaptor().on("mousemovebody", (e) => { if (!dragged) return; const p = R.viewportToGraph(e); G.setNodeAttribute(dragged, "x", p.x); G.setNodeAttribute(dragged, "y", p.y); e.preventSigmaDefault(); e.original.preventDefault(); e.original.stopPropagation(); });
  R.getMouseCaptor().on("mouseup", () => { if (dragged) G.removeNodeAttribute(dragged, "fixed"); dragged = null; });
  $$("#g-kinds button[data-k]").forEach((b) => b.addEventListener("click", () => { const k = b.dataset.k; hiddenKinds.has(k) ? hiddenKinds.delete(k) : hiddenKinds.add(k); b.classList.toggle("off", hiddenKinds.has(k)); R.refresh(); }));
  $("#g-live").addEventListener("click", () => { if (layout.isRunning()) { layout.stop(); clearTimeout(stopT); $("#g-live span").textContent = "off"; } else run(8000); });
  const cam = R.getCamera();
  $("#g-in").addEventListener("click", () => cam.animatedZoom({ duration: 300 }));
  $("#g-out").addEventListener("click", () => cam.animatedUnzoom({ duration: 300 }));
  $("#g-fit").addEventListener("click", () => cam.animatedReset({ duration: 500 }));
  $("#g-q").addEventListener("input", () => {
    const s = $("#g-q").value.trim().toLowerCase();
    if (!s) { $("#g-hits").innerHTML = ""; return; }
    const hits = []; G.forEachNode((n, a) => { if (hits.length < 40 && String(a.label).toLowerCase().includes(s)) hits.push([n, a]); });
    const rank = ["table", "condition", "drg", "state", "process", "concept", "diagnosis", "service", "drug", "provider", "physician", "beneficiary", "rule", "column"];
    hits.sort((x, y) => rank.indexOf(x[1].kind) - rank.indexOf(y[1].kind) || x[1].label.length - y[1].label.length);
    $("#g-hits").innerHTML = hits.slice(0, 8).map(([n, a]) => `<div data-n="${esc(n)}"><span>${esc(a.label)}</span><small>${esc((KIND[a.kind] || [0, a.kind])[1])}</small></div>`).join("");
    $$("#g-hits div").forEach((d) => d.addEventListener("click", () => { $("#g-hits").innerHTML = ""; selectNode(d.dataset.n); }));
  });
  function selectNode(n) {
    st.sel = n; setFocus(n);
    const d = R.getNodeDisplayData(n); if (d) cam.animate({ x: d.x, y: d.y, ratio: 0.3 }, { duration: 650 });
    const a = G.getNodeAttributes(n), k = KIND[a.kind] || ["#888", a.kind];
    const rels = G.edges(n).map((e) => { const o = G.opposite(n, e); return { o, rel: G.getEdgeAttribute(e, "rel"), via: G.getEdgeAttribute(e, "via"), a: G.getNodeAttributes(o) }; });
    const byKind = {}; for (const r of rels) (byKind[r.a.kind] ||= []).push(r);
    const props = Object.entries(a.props || {}).filter(([, v]) => v !== "" && v != null && typeof v !== "object");
    const box = $("#g-node"); box.hidden = false;
    box.innerHTML = `<div class="kind"><i style="background:${k[0]}"></i>${esc(k[1])} · ${rels.length} connection${rels.length === 1 ? "" : "s"}</div><h2>${esc(a.label)}</h2>
      ${props.length ? `<dl>${props.slice(0, 10).map(([p, v]) => `<dt>${esc(human(p))}</dt><dd>${esc(typeof v === "boolean" ? (v ? "yes" : "no") : typeof v === "number" ? num(v) : v)}</dd>`).join("")}</dl>` : ""}
      <div class="acts" style="margin:0 0 6px">${a.kind === "state" ? `<button class="btn" id="gn-twin">Show on the map</button>` : ""}</div>
      ${Object.entries(byKind).map(([kk, list]) => `<h4>${esc((KIND[kk] || [0, kk])[1])} · ${list.length}</h4>${list.slice(0, 12).map((r) => `<div class="grel" data-n="${esc(r.o)}"><span>${esc(r.a.label)}</span><em>${esc(human(r.rel || "").toLowerCase())}</em></div>`).join("")}${list.length > 12 ? `<div class="muted" style="font-size:12px;padding:6px 0">and ${list.length - 12} more</div>` : ""}`).join("")}`;
    $$("#g-node .grel").forEach((e) => e.addEventListener("click", () => selectNode(e.dataset.n)));
    $("#gn-twin")?.addEventListener("click", async () => { go("twin"); if (SM && a.props?.code != null) selectState(a.props.code); });
  }
  GX = { selectNode, G, pause: () => { if (layout.isRunning()) { layout.stop(); clearTimeout(stopT); $("#g-live span").textContent = "off"; } } };
}
async function openGraph(id) {
  if (!loaded.graph) { loaded.graph = true; go("graph"); await initGraph(); } else go("graph");
  if (GX && GX.G.hasNode(id)) setTimeout(() => GX.selectNode(id), 400);
}

// ======================================================================= glossary
async function initGlossary() {
  const g = await get("/api/glossary"), terms = g.terms || [];
  const cat = { Party: "blue", Financial: "green", Event: "red", Regulatory: "amber", Document: "blue", Entity: "blue", "Business term": "green",
    "Event record": "red", "Link record": "amber", Lookup: "", Measure: "green", Date: "blue", Category: "amber", "Code or ID": "", Attribute: "green", "Derived outcome": "red", Metric: "amber" };
  // Discover's own answers carry a confidence and whether they passed its data check: a failed one stays visible, marked.
  const shaky = (x) => x && x.status === "failed_check";
  const conf = (x) => (x && x.confidence != null ? `confidence ${Number(x.confidence).toFixed(2)}` : "");
  const flag = (x) => [conf(x), shaky(x) ? "failed its check against the data" : ""].filter(Boolean).join(", ");
  const draw = () => {
    const f = $("#o-q").value.toLowerCase();
    $("#terms").innerHTML = terms.filter((t) => !f || JSON.stringify(t).toLowerCase().includes(f)).map((t) => `<div class="term"><div class="th"><h3>${esc(t.term)}</h3><span>${shaky(t) ? `<span class="pill red" title="Failed its check against the data">failed check</span>` : ""}${t.confidence != null ? `<span class="pill" title="Discover's confidence">${esc(conf(t))}</span>` : ""}<span class="pill ${cat[t.category] || ""}">${esc(t.category)}</span></span></div><p>${esc(t.definition)}</p>${t.synonyms && t.synonyms.length ? `<p class="mut">Also called ${esc(t.synonyms.join(", "))}</p>` : ""}
      <div class="kv">${t.table ? `<span>Held in</span><span><span class="code">${esc(t.table)}</span> ${num(t.rows)} rows</span>` : t.tables?.length ? `<span>Held in</span><span>${t.tables.map((x) => `<span class="code">${esc(x.name)}</span> ${num(x.rows)} rows`).join(" · ")}</span>` : t.documents ? `<span>Held in</span><span>${t.documents} documents</span>` : ""}
      ${t.fields.length ? `<span>Fields</span><span>${t.fields.map((x) => `<span class="code${shaky(x) ? " warn" : ""}" title="${esc([x.property !== x.column.split(".")[1] ? x.property : "", x.meaning, flag(x)].filter(Boolean).join(" · "))}">${esc(x.column.split(".")[1])}</span>`).join(" ")}</span>` : ""}
      ${t.relates.length ? `<span>Relates to</span><span>${t.relates.map((r) => `<span title="${esc([r.meaning, r.child_role && r.parent_role ? `${r.child_role} → ${r.parent_role}` : "", flag(r)].filter(Boolean).join(" · "))}">${esc(r.via)} <b>${esc(r.to.join(", "))}</b>${shaky(r) ? ` <span class="pill red">unchecked</span>` : ""}</span>`).join("; ")}</span>` : ""}</div></div>`).join("");
  };
  $("#o-q").addEventListener("input", draw); draw();
  // Two tabs: the vocabulary, and the relations between its concepts (drawn when first shown: SVG lengths need a visible page).
  let drawn = false;
  const tab = (t) => {
    document.querySelectorAll("#o-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    document.getElementById("o-terms").hidden = t !== "terms"; document.getElementById("o-relv").hidden = t !== "rel";
    if (t === "rel" && !drawn) { drawn = true; drawOntology(terms, (term) => { document.getElementById("o-q").value = term; draw(); tab("terms"); }); }
  };
  document.querySelectorAll("#o-tabs button").forEach((b) => b.addEventListener("click", () => tab(b.dataset.t)));
}
// The ontology's classes and their object properties, as a class diagram.
const ONT_COLOR = { Entity: "#2779c2", "Event record": "#d9673f", "Link record": "#0f766e", Lookup: "#94a3b8", Measure: "#1baf7a", Date: "#6250d6", Category: "#c98a2b", "Code or ID": "#0891b2",
  Attribute: "#84a431", "Derived outcome": "#be185d", Metric: "#7c3aed", "Business term": "#1baf7a", Party: "#2779c2", Financial: "#1baf7a", Event: "#d9673f", Activity: "#0f766e", Regulatory: "#c98a2b", Document: "#6250d6", Location: "#64748b" };
const HIDDEN = new Set(); // categories switched off by clicking them in the legend
let hiddenSet = false;
function drawOntology(allTerms, onPick) {
  // A large vocabulary starts without its metrics (counts such as "Total Patients"): they are one click away in the legend.
  if (!hiddenSet) { hiddenSet = true; if (allTerms.length > 60) HIDDEN.add("Metric"); }
  const terms = allTerms.filter((t) => !HIDDEN.has(t.category));
  const svg = $("#o-map"); svg.innerHTML = "";
  // A relation names its target by the concept's label; match it to a term, allowing the short form ("Obligation").
  const find = (name) => terms.find((t) => t.term === name) || terms.find((t) => t.term.startsWith(name)) || terms.find((t) => t.term.endsWith(" " + name));
  const NW = 172, NH = 50;
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 22, ranksep: 150, edgesep: 12, marginx: 12, marginy: 12 });
  for (const t of terms) g.setNode(t.term, { width: NW, height: NH, t });
  const edges = [];
  for (const t of terms) for (const r of t.relates) for (const to of r.to) {
    const tgt = find(to); if (!tgt || tgt === t) continue;
    const name = `${t.term}|${r.via}|${tgt.term}`;
    g.setEdge(t.term, tgt.term, {}, name); // labels sit on the lines, so they take no layout space
    edges.push({ v: t.term, w: tgt.term, name, via: r.via, r });
  }
  dagre.layout(g);
  const G = g.graph(); svg.setAttribute("viewBox", `0 0 ${G.width} ${G.height}`); svg.style.aspectRatio = `${G.width} / ${G.height}`;
  // A graph much taller than the page cap would shrink its text to nothing: let it keep its size and scroll inside its panel.
  const panel = svg.closest(".omap") || svg.parentElement, fullW = Math.max(1000, svg.clientWidth || 1000), tall = G.height * (fullW / G.width) > 760 * 1.5;
  svg.style.maxHeight = tall ? "none" : ""; panel.style.maxHeight = tall ? "85vh" : "";
  const defs = el("defs", {}, svg);
  for (const [id, c] of [["oah", "#94a3b8"], ["oahb", "#2779c2"]]) el("path", { d: "M0,0 L10,5 L0,10 z", fill: c }, el("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: "userSpaceOnUse", orient: "auto" }, defs));
  const smooth = (p) => { let d = `M${p[0].x},${p[0].y}`; for (let i = 1; i < p.length - 1; i++) { const m = { x: (p[i].x + p[i + 1].x) / 2, y: (p[i].y + p[i + 1].y) / 2 }; d += ` Q${p[i].x},${p[i].y} ${m.x},${m.y}`; } const l = p[p.length - 1]; return d + ` L${l.x},${l.y}`; };
  const gE = el("g", {}, svg), gN = el("g", {}, svg), gL = el("g", {}, svg); // labels above the boxes
  for (const e of edges) {
    const d = g.edge(e.v, e.w, e.name);
    e.path = el("path", { d: smooth(d.points), fill: "none", stroke: e.r.status === "failed_check" ? "#d9673f" : "#94a3b8", "stroke-width": 1.3, "stroke-dasharray": e.r.status === "failed_check" ? "5 4" : "", "marker-end": "url(#oah)", class: "oe" }, gE);
    if (e.r.meaning) el("title", {}, e.path).textContent = `${e.v} ${e.via} ${e.w}: ${e.r.meaning}${e.r.status === "failed_check" ? " (failed its check against the data)" : ""}`;
  }
  // A relation many concepts share ("operated by company") is labelled once, near its target; the rest at their middle.
  const groups = {}; for (const e of edges) (groups[e.via + ">" + e.w] ||= []).push(e);
  for (const grp of Object.values(groups)) grp.forEach((e, i) => {
    if (grp.length > 2 && i) return;
    const L = e.path.getTotalLength(), p = e.path.getPointAtLength(L * (grp.length > 2 ? 0.82 : 0.5)), w = e.via.length * 6 + 14;
    const lb = el("g", { class: "ol" }, gL);
    el("rect", { x: p.x - w / 2, y: p.y - 9, width: w, height: 18, rx: 9, fill: "#fff", stroke: "#e2e8f0" }, lb);
    const tx = el("text", { x: p.x, y: p.y + 4, "text-anchor": "middle", "font-size": 11, fill: "#475569" }, lb); tx.textContent = e.via;
    for (const x of grp) x.label = lb;
  });
  const nodes = {}, base = (t) => (t && t.status === "failed_check" ? "#d9673f" : "#e2e8f0"); // a concept that failed Discover's data check keeps an orange outline
  for (const t of terms) {
    const n = g.node(t.term), x = n.x - NW / 2, y = n.y - NH / 2, c = ONT_COLOR[t.category] || "#64748b";
    const grp = el("g", { class: "on", cursor: "pointer" }, gN);
    el("rect", { x, y, width: NW, height: NH, rx: 8, fill: "#fff", stroke: base(t), "stroke-width": t.status === "failed_check" ? 1.6 : 1, class: "ob" }, grp);
    el("rect", { x, y: y + 8, width: 3, height: NH - 16, rx: 1.5, fill: c }, grp);
    const a = el("text", { x: x + 14, y: y + 21, "font-size": 13, "font-weight": 600, fill: "#0f172a" }, grp); a.textContent = t.term.length > 22 ? t.term.slice(0, 21) + "…" : t.term;
    const b = el("text", { x: x + 14, y: y + 38, "font-size": 11, fill: "#64748b" }, grp);
    b.textContent = t.table ? `${t.table} · ${num(t.rows)}` : t.tables?.length ? (t.tables.length === 1 ? `${t.tables[0].name} · ${num(t.tables[0].rows)}` : `${t.tables.length} tables`) : t.documents ? `${t.documents} documents` : t.category.toLowerCase();
    el("title", {}, grp).textContent = t.definition + (t.status === "failed_check" ? " (failed its check against the data)" : "");
    nodes[t.term] = grp;
    grp.addEventListener("mouseenter", () => focus(t.term)); grp.addEventListener("mouseleave", () => focus(null));
    grp.addEventListener("click", () => onPick(t.term));
  }
  function focus(term) {
    const near = new Set(term ? [term] : []);
    for (const e of edges) { const on = term && (e.v === term || e.w === term); if (on) { near.add(e.v); near.add(e.w); }
      e.path.setAttribute("stroke", on ? "#2779c2" : "#94a3b8"); e.path.setAttribute("stroke-width", on ? 2 : 1.3); e.path.setAttribute("marker-end", on ? "url(#oahb)" : "url(#oah)");
      e.path.style.opacity = !term || on ? 1 : 0.12; if (on) gE.appendChild(e.path); }
    for (const e of edges) if (e.label) e.label.style.opacity = !term || edges.some((x) => x.label === e.label && (x.v === term || x.w === term)) ? 1 : 0.1;
    for (const [k, grp] of Object.entries(nodes)) { grp.style.opacity = !term || near.has(k) ? 1 : 0.3; grp.querySelector(".ob").setAttribute("stroke", k === term ? "#2779c2" : base(terms.find((x) => x.term === k))); }
  }
  const used = [...new Set(allTerms.map((t) => t.category))];
  $("#o-key").innerHTML = used.map((c) => `<span class="lg${HIDDEN.has(c) ? " off" : ""}" data-c="${esc(c)}" title="Click to show or hide"><i class="sw" style="background:${ONT_COLOR[c] || "#64748b"}"></i>${esc(c)}</span>`).join("") + ` · ${terms.length} concepts · ${edges.length} relations` + (terms.some((t) => t.status === "failed_check") ? ` · <i class="sw" style="background:#fff;border:2px solid #d9673f"></i>failed its data check` : "");
  $("#o-key").querySelectorAll(".lg").forEach((b) => b.addEventListener("click", () => { const c = b.dataset.c; if (HIDDEN.has(c)) HIDDEN.delete(c); else HIDDEN.add(c); drawOntology(allTerms, onPick); }));
}

// ======================================================================= Ask Discover
const SUGGEST = [ // [chip label, icon, prompt]: a chip fills the prompt box, as in Forge
  ["Cost drivers", "i-flame", "The top 10% of beneficiaries account for most of 2009 reimbursement. Who are they: which chronic conditions, ESRD status and inpatient use do they share?"],
  ["Readmissions", "i-shield", "Which DRGs and diagnoses are most often followed by an inpatient readmission within 30 days, and which chronic conditions do those beneficiaries have?"],
  ["States", "i-map", "Which states have the highest cost per beneficiary in 2009 and what explains the difference: conditions, ESRD or inpatient use?"],
  ["Drug spend", "i-book", "Which drugs (NDC) account for the most Part D cost, and how does patient pay compare with total cost?"],
];
const history = [];
const TOOL = { query_database: "Querying PostgreSQL", discover_process: "Reading Discover's processes", discover_rules: "Reading Discover's rules", knowledge_graph: "Walking the knowledge graph", glossary: "Checking the vocabulary" };
$("#suggest").innerHTML = SUGGEST.map(([t, ic, q]) => `<li><button type="button" data-q="${esc(q)}" title="${esc(q)}"><svg><use href="#${ic}"/></svg>${esc(t)}</button></li>`).join("");
const askBox = $("#ask-q");
const fitBox = () => { askBox.style.height = "auto"; askBox.style.height = Math.min(200, askBox.scrollHeight) + "px"; $("#ask-send").disabled = busy || !askBox.value.trim(); };
$$("#suggest button").forEach((b) => b.addEventListener("click", () => { askBox.value = b.dataset.q; fitBox(); askBox.focus(); }));
askBox.addEventListener("input", fitBox);
askBox.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#ask-form").requestSubmit(); } });
$("#ask-form").addEventListener("submit", (e) => { e.preventDefault(); const q = askBox.value.trim(); if (q) askQ(q); });
function render(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]{2,80})\]/g, '<span class="src">$1</span>');
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let h = "", list = [];
  const flush = () => { if (list.length) { h += `<ul>${list.map((l) => `<li>${l}</li>`).join("")}</ul>`; list = []; } };
  lines.forEach((l, i) => {
    const b = l.match(/^[-•*]\s+(.*)/), a = l.match(/^\**action\**\s*:\**\s*(.*)/i);
    if (b) list.push(inline(b[1]));
    else if (a) { flush(); h += `<div class="action"><b>Recommended action</b>${inline(a[1])}</div>`; }
    else { flush(); h += i === 0 ? `<p class="head">${inline(l)}</p>` : `<p>${inline(l)}</p>`; }
  });
  flush(); return h;
}
let busy = false;
// One chip per kind of step, however often the agent repeats it.
function addStep(steps, label) {
  let sp = [...steps.children].find((x) => x.dataset.l === label);
  if (!sp) { sp = document.createElement("span"); sp.className = "step"; sp.dataset.l = label; sp.textContent = label; steps.appendChild(sp); }
  sp.classList.add("run");
}
// One more decision, found live by the agent from the same context (not a written query).
async function liveAlert(known) {
  if (busy) return;
  busy = true;
  const btn = $("#agent-alert"); btn.disabled = true; btn.textContent = "Agent is looking";
  const row = document.createElement("div"); row.className = "al agent";
  row.innerHTML = `<div><div class="v">Live</div><span class="lv"><i style="background:var(--cobalt)"></i>Found by the agent</span></div><div><div class="steps"></div><div class="body"><p class="muted">Reading the database and documents</p></div></div><div></div>`;
  $("#alerts-live").prepend(row);
  const steps = row.querySelector(".steps"), body = row.querySelector(".body");
  const q = `Find one more finding a Medicare analytics team should act on from this claims data, other than these, which are already known: ${known.join("; ")}. Look at the data first. Answer in your usual format.`;
  let seg = "";
  try {
    const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: q }] }) });
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k; while ((k = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text") { seg += ev.text; body.innerHTML = render(seg); }
        else if (ev.type === "break") seg = "";
        else if (ev.type === "tool") addStep(steps, TOOL[ev.name] || ev.name);
        else if (ev.type === "tool_done") { const sp = [...steps.children].reverse().find((x) => x.classList.contains("run")); if (sp) sp.classList.remove("run"); }
        else if (ev.type === "error") body.innerHTML = `<p style="color:var(--red)">${esc(ev.message)}</p>`;
      }
    }
  } catch (e) { body.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`; }
  busy = false; btn.disabled = false; btn.textContent = "Ask the agent to find another";
}
async function askQ(q) {
  if (busy) return;
  busy = true; askBox.value = ""; fitBox(); $("#chat").classList.add("started");
  history.push({ role: "user", content: q });
  const u = document.createElement("div"); u.className = "msg user"; u.textContent = q; $("#thread").appendChild(u);
  const b = document.createElement("div"); b.className = "msg bot"; b.innerHTML = `<div class="steps"></div><div class="body"><p class="muted">Thinking</p></div>`; $("#thread").appendChild(b);
  const steps = b.querySelector(".steps"), body = b.querySelector(".body");
  let seg = "";
  try {
    const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }) });
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k; while ((k = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 2);
        if (!line.startsWith("data: ")) continue;
        const ev = JSON.parse(line.slice(6));
        if (ev.type === "text") { seg += ev.text; body.innerHTML = render(seg); }
        else if (ev.type === "break") { seg = ""; body.innerHTML = `<p class="muted">Working</p>`; }
        else if (ev.type === "tool") addStep(steps, TOOL[ev.name] || ev.name);
        else if (ev.type === "tool_done") { const s = [...steps.children].reverse().find((x) => x.classList.contains("run")); if (s) { s.classList.remove("run"); if (ev.rows != null) s.textContent += ` · ${ev.rows} rows`; } }
        else if (ev.type === "error") body.innerHTML = `<p style="color:var(--red)">${esc(ev.message)}</p>`;
      }
    }
  } catch (e) { body.innerHTML = `<p style="color:var(--red)">${esc(e.message)}</p>`; }
  if (seg) history.push({ role: "assistant", content: seg }); else history.pop();
  busy = false; b.scrollIntoView({ block: "end", behavior: "smooth" });
}

const INIT = { home: initHome, sources: initSources, twin: initTwin, process: initProcess, rules: initRules, graph: initGraph, glossary: initGlossary };
loaded.home = true; initHome();
}
