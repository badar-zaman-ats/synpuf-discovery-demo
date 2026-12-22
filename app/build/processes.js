// Process model and event log for the demo, trimmed from ASCEND Discover's output on this database.
//
//   node build/processes.js     -> data/process/model.json, data/process/event_log.csv
//
// model.json: per object type the counts, start/end activities, directly-follows edges and the 25
//   most frequent variants of the FULL process, from Discover's pm4py output (with_dedupe.json).
// event_log.csv: a deterministic SAMPLE of whole cases per object type (a hash of the case id picks
//   the cases, so a re-run on the same Discover output gives the same file), streamed from Discover's
//   1 GB event log. Events are de-duplicated the way Discover's model is (same activity, same
//   timestamp, same case counts once). Column 5 is beneficiaries.id of the beneficiary the case
//   belongs to (empty when a case spans many beneficiaries: DRG, hospital, admitting diagnosis).
// Names: Discover prefixes tables with the source name (synpuf_db__); the demo uses the database's own table names.
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { spawnSync } = require("child_process");

// Discover's pm4py output is 240 MB of JSON: parsing it needs a bigger heap.
if (!process.env.PROCESSES_CHILD) {
  const r = spawnSync(process.execPath, ["--max-old-space-size=8192", __filename, ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, PROCESSES_CHILD: "1" } });
  process.exit(r.status === null ? 1 : r.status);
}

const { DATA, DISCOVER_OUT, q, pool, stripPrefix: strip } = require("../common");
// Sample size per object type: up to `cases` whole cases, stopping early at `events` events, so the
// whole file stays near 20 MB. Types with long cases (a beneficiary's 154 events on average) get fewer cases.
const SAMPLE = {
  beneficiaries: { cases: 6000, events: 100000 },
  admitting_diagnosis: { cases: 6000, events: 35000 },
  drg: { cases: 6000, events: 25000 },
  provider: { cases: 6000, events: 25000 },
  inpatient_claims: { cases: 6000, events: 24000 },
  outpatient_claims: { cases: 3000, events: 6000 },
  carrier_claims: { cases: 3000, events: 6000 },
};
const GRAIN = {
  beneficiaries: "beneficiary (beneficiaries.id)", inpatient_claims: "inpatient claim (inpatient_claims.id)", outpatient_claims: "outpatient claim (outpatient_claims.id)",
  carrier_claims: "physician claim (carrier_claims.id)", admitting_diagnosis: "admitting diagnosis code (ICD-9)", drg: "DRG code", provider: "hospital (provider number)",
};
// Events on the same day get a fixed order: the claim's start, the admission (or fill), the claim's
// end, the discharge, then the death. (Discover's pm4py variants break same-day ties in no fixed
// order, so its variant counts for stays that begin and end on one day differ from the sample's.)
const TIE = (a) => /claim_from_date$/.test(a) ? 0 : /(admission_date|service_date)$/.test(a) ? 1 : /claim_thru_date$/.test(a) ? 2 : /discharge_date$/.test(a) ? 3 : 4;
const byTime = (x, y) => (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : TIE(x[0]) - TIE(y[0]));
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h / 4294967296; };

(async () => {
  const t0 = Date.now();
  const pmRaw = JSON.parse(fs.readFileSync(path.join(DISCOVER_OUT, "pm4py", "with_dedupe.json"), "utf8"));
  const pm = {};
  for (const [k, v] of Object.entries(pmRaw)) pm[strip(k)] = v;
  const types = Object.keys(pm);

  // ------------------------------------------------------------ pass over Discover's event log
  const logPath = path.join(DISCOVER_OUT, "_work", "event_log", "event_log.csv");
  const rate = {};
  for (const t of types) { const s = SAMPLE[t] || { cases: 3000, events: 6000 }; rate[t] = Math.min(1, (s.cases * 1.6) / pm[t].num_cases); }
  const seen = {}, picked = {}; // seen: type -> { cases, events } after de-duplication; picked: type -> Map(key -> {h, ev})
  let cur = null, curEv = [], rows = 0;
  const flush = () => {
    if (!cur) return;
    const i = cur.indexOf(":"), type = strip(cur.slice(0, i)), key = cur.slice(i + 1);
    const dd = new Set(), ev = [];
    for (const e of curEv) { const k = e[0] + "|" + e[1]; if (!dd.has(k)) { dd.add(k); ev.push(e); } }
    const s = (seen[type] ||= { cases: 0, events: 0 });
    s.cases++; s.events += ev.length;
    const h = hash(`${type}:${key}`);
    if (h < (rate[type] ?? 0)) (picked[type] ||= new Map()).set(key, { h, ev });
  };
  const rl = readline.createInterface({ input: fs.createReadStream(logPath, { highWaterMark: 1 << 20 }), crlfDelay: Infinity });
  let first = true;
  for await (const line of rl) {
    if (first) { first = false; continue; }
    if (!line) continue;
    rows++;
    const a = line.indexOf(","), b = line.indexOf(",", a + 1), c = line.indexOf(",", b + 1), d = line.indexOf(",", c + 1);
    const caseId = line.slice(0, a);
    if (caseId !== cur) { flush(); cur = caseId; curEv = []; }
    curEv.push([strip(line.slice(b + 1, c)), line.slice(c + 1, d).replace(/\+00:00$/, "")]);
  }
  flush();
  console.log(`read ${rows} event rows in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  for (const t of types) console.log(`  ${t}: log has ${seen[t]?.cases} cases / ${seen[t]?.events} events after de-duplication; pm4py says ${pm[t].num_cases} / ${pm[t].num_events}`);

  // ------------------------------------------------------------ sample, whole cases, by hash order
  const chosen = {};
  for (const t of types) {
    const cap = SAMPLE[t] || { cases: 3000, events: 6000 };
    const list = [...(picked[t] || new Map()).entries()].sort((x, y) => x[1].h - y[1].h);
    const keep = []; let n = 0;
    for (const [key, v] of list) { if (keep.length >= cap.cases || n + v.ev.length > cap.events) break; keep.push([key, v.ev]); n += v.ev.length; }
    chosen[t] = keep.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  }

  // ------------------------------------------------------------ the beneficiary of each case (beneficiaries.id)
  const benOf = {};
  const lookup = async (t, table) => {
    benOf[t] = new Map();
    const ids = chosen[t].map(([k]) => Number(k)).filter(Number.isFinite);
    for (let i = 0; i < ids.length; i += 5000) for (const r of await q(`select id, beneficiary_id from ${table} where id = any($1)`, [ids.slice(i, i + 5000)])) benOf[t].set(String(r.id), r.beneficiary_id);
  };
  if (chosen.beneficiaries) {
    benOf.beneficiaries = new Map();
    // Discover keys a beneficiary case on beneficiaries.id or on the business key desynpuf_id,
    // whichever it chose for the run; both map to beneficiaries.id here.
    const keys = chosen.beneficiaries.map(([k]) => String(k));
    for (let i = 0; i < keys.length; i += 5000) for (const r of await q(`select id, desynpuf_id from beneficiaries where id::text = any($1) or desynpuf_id = any($1)`, [keys.slice(i, i + 5000)])) {
      benOf.beneficiaries.set(String(r.id), r.id);
      benOf.beneficiaries.set(String(r.desynpuf_id).trim(), r.id);
    }
  }
  for (const t of ["inpatient_claims", "outpatient_claims", "carrier_claims"]) if (chosen[t]) await lookup(t, t);

  // ------------------------------------------------------------ event_log.csv
  const csv = ["case_id,object_type,activity,timestamp,beneficiary_id"];
  const stat = {};
  for (const t of types) {
    let n = 0, withBen = 0;
    for (const [key, ev] of chosen[t]) {
      ev.sort(byTime);
      const ben = benOf[t]?.get(key);
      if (ben) withBen++;
      for (const [act, ts] of ev) { csv.push(`${t}:${key},${t},${act},${ts},${ben ?? ""}`); n++; }
    }
    stat[t] = { cases: chosen[t].length, events: n, withBen };
  }
  const dir = path.join(DATA, "process");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "event_log.csv"), csv.join("\n") + "\n");

  // ------------------------------------------------------------ model.json (the FULL process, from pm4py)
  const model = {};
  for (const t of types) {
    const v = pm[t];
    const edges = (v.dfg_edges || []).map((e) => ({ source: strip(e.source), target: strip(e.target), count: e.count ?? e.frequency, frequency: e.frequency ?? e.count })).sort((a, b) => b.count - a.count);
    model[t] = {
      grain: GRAIN[t] || t, num_cases: v.num_cases, num_events: v.num_events, num_activities: v.num_activities,
      duplicate_events_collapsed: v.duplicate_events_collapsed, source_tables: (v.source_tables || []).map(strip),
      built_from: "ASCEND Discover's mined event log (pm4py), de-duplicated: " + (v.source_tables || []).map(strip).join(", "),
      start_activities: Object.fromEntries(Object.entries(v.start_activities || {}).map(([k, c]) => [strip(k), c])),
      end_activities: Object.fromEntries(Object.entries(v.end_activities || {}).map(([k, c]) => [strip(k), c])),
      dfg_edges: edges,
      variants: [...(v.variants || [])].sort((a, b) => b.count - a.count).slice(0, 25).map((x) => ({ count: x.count, sequence: x.sequence.map(strip) })),
      variants_total: (v.variants || []).length,
      sampled_cases: stat[t].cases, sampled_events: stat[t].events,
    };
  }
  fs.writeFileSync(path.join(dir, "model.json"), JSON.stringify(model, null, 1));
  for (const t of types) console.log(`${t}: model ${model[t].num_cases} cases / ${model[t].num_events} events / ${model[t].variants_total} variants; csv sample ${stat[t].cases} cases / ${stat[t].events} events (${stat[t].withBen} with a beneficiary)`);
  console.log(`event_log.csv ${(fs.statSync(path.join(dir, "event_log.csv")).size / 1e6).toFixed(1)} MB, model.json ${(fs.statSync(path.join(dir, "model.json")).size / 1e6).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
