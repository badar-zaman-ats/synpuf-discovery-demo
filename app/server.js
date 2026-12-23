// ASCEND Discover · Medicare claims — live demo server.
//
//   node server.js            then open http://127.0.0.1:8740
//
// Sources: an RDS PostgreSQL database of CMS DE-SynPUF (synthetic Medicare beneficiaries and their
// claims, no real patients) and ASCEND Discover's output on it, from the package that DISCOVER_PACKAGE
// names (common.js; the database is the one the run read). Processes, rules and links are Discover's
// output. The knowledge graph, ontology, vocabulary and the checked rules come from the package's
// app/data (built by build/*.js); a package without them shows Discover's own graph, rules and ontology.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { DATA, DISCOVER_OUT, PACKAGE, DB_NAME, stripPrefix, q, readOnly, claude, awsCredentials, MODEL, readJson } = require("./common");
const { buildJoins } = require("./build/joins");
const { layoutGraph } = require("./build/layout");
const AnthropicMod = require("@anthropic-ai/sdk");
const Anthropic = AnthropicMod.default || AnthropicMod;

const HERE = __dirname;
const PORT = Number(process.env.PORT || 8740);

// ---------------------------------------------------------------- Discover's output
// Discover's output and the built data ship as a separate package (see README, "Choose the package").
// Only Discover's rule set is required; every file in app/data is optional.
if (!fs.existsSync(path.join(DISCOVER_OUT, "ir", "ir.json"))) {
  console.error(`\nNo Discover run found. Package: ${PACKAGE.root}\nExpected a run folder with ir/ir.json, for example ${path.join(DISCOVER_OUT, "ir", "ir.json")}` +
    (PACKAGE.runs.length ? `\nRuns in the package: ${PACKAGE.runs.join(", ")} (choose one with DISCOVER_RUN)` : "") +
    "\n\nSet DISCOVER_PACKAGE in .env to a package zip, the folder it was unzipped into, or a Discovery output folder (README: 'Choose the package').\n");
  process.exit(1);
}
const D = (...p) => path.join(DISCOVER_OUT, ...p);
// Processes: built from Discover's event log (build/processes.js, trimmed) when present, else Discover's own file.
const builtModel = readJson(path.join(DATA, "process", "model.json"), null);
const PROCS_BY = "discover";
// Discover's own pm4py file names activities and object types with the source prefix; strip it, as build/processes.js does.
function fromPm4py(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (!v || typeof v !== "object") continue;
    const keys = (o) => Object.fromEntries(Object.entries(o || {}).map(([a, c]) => [stripPrefix(a), c]));
    out[stripPrefix(k)] = { ...v, grain: stripPrefix(k), source_tables: (v.source_tables || []).map(stripPrefix),
      built_from: "ASCEND Discover's mined event log (pm4py): " + (v.source_tables || []).map(stripPrefix).join(", "),
      start_activities: keys(v.start_activities), end_activities: keys(v.end_activities),
      dfg_edges: (v.dfg_edges || []).map((e) => ({ ...e, source: stripPrefix(e.source), target: stripPrefix(e.target), count: e.count ?? e.frequency })).sort((a, b) => b.count - a.count),
      variants: [...(v.variants || [])].sort((a, b) => b.count - a.count).map((x) => ({ count: x.count, sequence: x.sequence.map(stripPrefix) })) };
  }
  return out;
}
const pm4py = builtModel || fromPm4py(readJson(D("pm4py", "with_dedupe.json"), {}));
const ir = readJson(D("ir", "ir.json"), { rule_set: { rules: [] } });
const optimization = readJson(D("_work", "process_optimization", "process_optimization.json"), { bottlenecks: [], recommendations: [], summary: "" });
const metrics = readJson(D("_work", "process_optimization", "process_metrics.json"), []);
const decisions = readJson(D("ocel", "decisions.json"), {});
const MIN_CASES = 10; // object types with fewer cases are shown in the rules, not as a process

// Discover's event log, per object type: Map(caseKey -> [[activity, ms], ...])
const traces = {};
{
  const p = path.join(DATA, "process", "event_log.csv");
  if (fs.existsSync(p)) {
    const lines = fs.readFileSync(p, "utf8").split(/\r?\n/).slice(1);
    for (const line of lines) {
      if (!line) continue;
      const [caseId, type, activity, ts] = line.split(",");
      const t = Date.parse(String(ts).replace(" ", "T"));
      if (Number.isNaN(t)) continue;
      const key = caseId.slice(caseId.indexOf(":") + 1);
      const m = (traces[type] ||= new Map());
      (m.get(key) || m.set(key, []).get(key)).push([activity, t]);
    }
    for (const m of Object.values(traces)) for (const ev of m.values()) ev.sort((a, b) => a[1] - b[1]);
  }
}
// Rules: Discover's mined rule set, and the rules we checked on every row (build/rules.js), in one format.
// `by` says which, so nothing we checked is ever called mined.
const discoverRules = ((ir.rule_set || {}).rules || []).map((r) => ({ ...r, by: "discover" }));
const checkedRules = (readJson(path.join(DATA, "rules.json"), { rule_set: { rules: [] } }).rule_set.rules || []).map((r) => ({ ...r, id: "c" + r.id, by: "checked" }));
const RULES_BY = discoverRules.length && checkedRules.length ? "both" : discoverRules.length ? "discover" : "checked";
const rules = [...discoverRules, ...checkedRules].map((r) => ({
  id: r.id, text: stripPrefix(r.text || ""), expression: r.expression, severity: r.severity, scope: r.scope,
  level: r.provenance?.level || ((f) => f.includes("pm4py") || (f.includes("declare4py") && r.form !== "row_predicate") ? "business" : "column")(r.provenance?.found_by || []),
  tables: (r.scope?.tables || []).map(stripPrefix), columns: (r.scope?.columns || []).map((c) => c.split(".").pop()), implied_by_ddl: r.provenance?.implied_by_ddl, violations: r.provenance?.violations, kind: r.form,
  rows_checked: r.provenance?.rows_checked, check_sql: r.provenance?.check_sql, by: r.by,
}));
// Joins: app/data/joins.json, else measured on the database at start-up (build/joins.js).
let joins = readJson(path.join(DATA, "joins.json"), null);
const labels = readJson(path.join(DATA, "labels.json"), { activities: {}, processes: {} });
const WORKFLOWS = labels.workflows ? new Set(labels.workflows) : null;
const processList = () => Object.entries(pm4py).filter(([k, v]) => v && v.num_cases >= MIN_CASES && (!WORKFLOWS || WORKFLOWS.has(k)))
  .map(([k, v]) => ({ type: k, cases: v.num_cases, events: v.num_events, variants: (v.variants || []).length, activities: new Set((v.dfg_edges || []).flatMap((e) => [e.source, e.target])).size }))
  .sort((a, b) => b.cases - a.cases);
const processes = processList();

function processDetail(type) {
  const p = pm4py[type];
  if (!p || !processes.some((x) => x.type === type)) return null;
  const m = traces[type] || new Map();
  // Cap the cases sent to the browser: the map, replay and what-if are computed from a sample.
  const all = [...m.entries()];
  const step = Math.max(1, Math.ceil(all.length / 6000));
  return {
    type, by: PROCS_BY, built_from: p.built_from, cases: p.num_cases, events: p.num_events, grain: p.grain,
    start: p.start_activities, end: p.end_activities, edges: p.dfg_edges || [],
    variants: (p.variants || []).slice(0, 25).map((v) => ({ count: v.count, sequence: v.sequence })),
    transitions: metrics.filter((x) => x.object_type === type && x.kind === "transition"),
    sampled: (step > 1 || all.length < p.num_cases) ? all.length : null,
    cases_list: all.filter((_, i) => i % step === 0).map(([id, ev]) => ({ id, ev, banks: [] })),
  };
}

// ---------------------------------------------------------------- graph
// The knowledge graph: app/data/graph.json, else Discover's own graph (export/graph.jsonld).
function discoverGraph() {
  const ld = readJson(D("export", "graph.jsonld"), null);
  const items = (ld && ld["@graph"]) || [];
  const kindOf = (t) => String(t || "entity").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const nodes = items.filter((x) => x["semantica:source"] === undefined).map((x) => ({ id: x["@id"], kind: kindOf(x["semantica:type"]), label: stripPrefix(x["semantica:text"] ?? x["@id"]), props: {} }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = items.filter((x) => x["semantica:source"] !== undefined).map((x) => ({ s: x["semantica:source"]["@id"], t: x["semantica:target"]["@id"], type: x["semantica:type"], via: "Discover" }))
    .filter((e) => ids.has(e.s) && ids.has(e.t));
  return { nodes, edges };
}
const GRAPH_BY = fs.existsSync(path.join(DATA, "graph.json")) ? "built" : "discover";
const graph = readJson(path.join(DATA, "graph.json"), null) || discoverGraph();
const byId = new Map(graph.nodes.map((n) => [n.id, n]));
const adj = new Map();
for (const e of graph.edges) {
  (adj.get(e.s) || adj.set(e.s, []).get(e.s)).push(e);
  (adj.get(e.t) || adj.set(e.t, []).get(e.t)).push(e);
}
const KIND_RANK = { table: 0, condition: 1, drg: 2, state: 3, diagnosis: 4, service: 5, drug: 6, process: 7, rule: 8, column: 9 };
function findNodes(text, limit = 20) {
  const s = String(text || "").trim().toLowerCase();
  if (!s) return [];
  return graph.nodes.filter((n) => n.label.toLowerCase().includes(s) || n.id.toLowerCase().includes(s))
    .sort((a, b) => (a.label.toLowerCase() === s ? -1 : 0) - (b.label.toLowerCase() === s ? -1 : 0) || (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9) || (b.props?.n || 0) - (a.props?.n || 0) || a.label.length - b.label.length)
    .slice(0, limit);
}
function neighbourhood(id, PER = 8) {
  const start = byId.get(id);
  if (!start) return null;
  const keep = new Map([[id, start]]), edges = [], counts = {};
  for (const e of adj.get(id) || []) {
    const other = e.s === id ? e.t : e.s, on = byId.get(other);
    if (!on) continue;
    const key = `${e.type}|${on.kind}`;
    counts[key] = (counts[key] || 0) + 1;
    if (counts[key] > PER) continue;
    keep.set(other, on); edges.push(e);
  }
  const hidden = Object.entries(counts).filter(([, n]) => n > PER).map(([k, n]) => { const [rel, kind] = k.split("|"); return { rel, kind, total: n, shown: PER }; });
  return { focus: id, nodes: [...keep.values()], edges, hidden };
}

const glossary = readJson(path.join(DATA, "glossary.json"), null);
// Vocabulary: app/data/glossary.json, else Discover's ontology (ontology.json): its classes, with the
// names and comments Discover gave them, each on the table it was inferred from. A relation is shown
// only where a declared foreign key, or a link Discover confirmed (not a candidate), joins the two
// classes' tables. The ontology's own object property lists every domain against every range, so
// pairing those would show links the data does not have. Built after start-up (needs SCHEMA and joins).
let VOCAB = glossary;
let VOCAB_SOURCE = glossary ? "glossary.json" : null;
// Discover's semantic layer (semantics/semantics.json, written when a run's semantics step ran with a model):
// a description for each table and column, a name and a sentence for each link, and business terms. Each item
// carries its confidence and whether it passed Discover's check against the data; a guess that failed its check
// stays in, marked, with its confidence capped by Discover. Links the model did not describe are left out.
function semanticsVocabulary() {
  const sem = readJson(D("semantics", "semantics.json"), null);
  if (!sem || !sem.tables || !Object.keys(sem.tables).length) return null;
  const used = new Map(), nameOf = new Map();
  for (const [table, t] of Object.entries(sem.tables)) {
    const base = (t.entity || "").trim() || stripPrefix(table);
    nameOf.set(table, used.has(base) ? `${base} (${stripPrefix(table)})` : base); used.set(base, table);
  }
  const mark = (o) => ({ confidence: o.confidence ?? null, status: o.status || null });
  // What each table is, as Discover's process step decided it (ocel/decisions.json): an entity, an event record, a link
  // record (rows that join entities, such as claim lines) or a lookup list. A run without that file keeps "Entity".
  const TABLE_ROLE = { entity: "Entity", event_record: "Event record", link: "Link record", lookup: "Lookup" };
  const roleOf = new Map((readJson(D("ocel", "decisions.json"), null)?.meaning?.tables || []).filter((x) => x.table && TABLE_ROLE[x.role]).map((x) => [x.table, TABLE_ROLE[x.role]]));
  // A business term takes its category from the role Discover gave its columns (measure, date, category, code or id).
  const COL_CAT = { measure: "Measure", timestamp: "Date", category: "Category", identifier: "Code or ID", reference: "Code or ID", attribute: "Attribute", flag: "Attribute" };
  const colRole = (ref) => { const [tk, ...c] = ref.split("."); return sem.tables[tk]?.columns?.[c.join(".")]?.role; };
  const termCategory = (cols) => { const n = {}; for (const r of cols) { const c = COL_CAT[colRole(r)]; if (c) n[c] = (n[c] || 0) + 1; } return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || "Business term"; };
  const rowsOf = (tk) => { const live = (SCHEMA || []).find((x) => x.name === stripPrefix(tk)); return live ? live.rows : sem.tables[tk].rows ?? null; };
  const tablesOf = (cols) => { const seen = new Map(); for (const ref of cols || []) { const tk = ref.split(".")[0]; if (sem.tables[tk] && !seen.has(tk)) seen.set(tk, { name: stripPrefix(tk), rows: rowsOf(tk) }); } return [...seen.values()]; };
  const fieldsOf = (cols) => (cols || []).map((ref) => ({ property: ref.split(".").pop(), column: stripPrefix(ref.split(".")[0]) + "." + ref.split(".").slice(1).join("."), meaning: "", examples: [] }));
  const terms = Object.entries(sem.tables).map(([table, t]) => {
    // Discover words each link as a verb read from the parent to the child ("a carrier claim itemizes its service lines"),
    // so the relation is listed on the parent table and points at the child table.
    const relates = ((sem.relations || {}).links || []).filter((l) => l.parent_table === table && l.name && sem.tables[l.child_table]).map((l) => ({
      via: l.name, to: [nameOf.get(l.child_table)], meaning: l.meaning || "", parent_role: l.parent_role || "", child_role: l.child_role || "", cardinality: l.cardinality || "", ...mark(l) }))
      .filter((r, i, all) => all.findIndex((x) => x.via === r.via && x.to[0] === r.to[0]) === i);
    return { class: nameOf.get(table), term: nameOf.get(table), definition: t.description || "", grain: t.grain || "", category: roleOf.get(table) || "Entity", table: stripPrefix(table), rows: rowsOf(table), documents: null,
      fields: Object.entries(t.columns || {}).map(([col, c]) => ({ property: c.business_name || col, column: `${stripPrefix(table)}.${col}`, meaning: c.description || "", examples: [], role: c.role || "", ...mark(c) })),
      relates, ...(t.confidence != null ? { confidence: t.confidence } : {}), status: relates.some((r) => r.status === "failed_check") ? "has_unchecked_links" : null };
  });
  const taken = new Set(terms.map((t) => t.term.toLowerCase()));
  const nameFor = (base, kind) => { const name = taken.has(base.toLowerCase()) ? `${base} (${kind})` : base; taken.add(name.toLowerCase()); return name; };
  const termsByCol = new Map(); // column -> the business terms that cover it
  for (const m of sem.terms || []) {
    if (!m.name) continue;
    // A business term can share a name with a table's entity ("Patient"); the page keys concepts by name, so keep both.
    const name = nameFor(m.name, "business term");
    for (const ref of m.columns || []) (termsByCol.get(ref) || termsByCol.set(ref, []).get(ref)).push({ name, size: (m.columns || []).length });
    // The tables a term's columns live in. Each gets one link: Discover recorded the columns, so this adds no relation it
    // did not measure. A term inside one table is an attribute of it; a term across tables appears in each.
    const byTable = new Map();
    for (const ref of m.columns || []) { const [tk, ...col] = ref.split("."); if (sem.tables[tk]) (byTable.get(tk) || byTable.set(tk, []).get(tk)).push(col.join(".")); }
    const found = [...byTable].map(([tk, cols]) => ({ via: byTable.size === 1 ? "attribute of" : "appears in", to: [nameOf.get(tk)],
      meaning: `Columns for "${m.name}" in ${stripPrefix(tk)}: ${cols.slice(0, 8).join(", ")}${cols.length > 8 ? ", …" : ""}` })); // a measured fact: a term's own check is shown on its box
    terms.push({ class: name, term: name, definition: m.definition || "", synonyms: m.synonyms || [], category: termCategory(m.columns || []), table: null, tables: tablesOf(m.columns), rows: null, documents: null,
      fields: fieldsOf(m.columns), relates: found, ...mark(m) });
  }
  // Derived outcomes and metrics: Discover ran each one's SQL against the data, so the columns it names are measured.
  // Each points at the most specific business term that covers one of its columns, else at the column's table.
  const pick = (ref) => { const best = (termsByCol.get(ref) || []).slice().sort((a, b) => a.size - b.size)[0]; const tk = ref.split(".")[0]; return best ? best.name : sem.tables[tk] ? nameOf.get(tk) : null; };
  const addCalc = (x, category, verb, definition, sql) => {
    if (!x.name) return;
    const name = nameFor(x.name, category.toLowerCase());
    const to = [...new Set((x.columns || []).map(pick).filter(Boolean))].slice(0, 6);
    terms.push({ class: name, term: name, definition, category, table: null, tables: tablesOf(x.columns), rows: null, documents: null, fields: fieldsOf(x.columns),
      relates: to.map((t) => ({ via: verb, to: [t], meaning: String(sql || "").slice(0, 240) })),
      confidence: x.confidence ?? null, status: x.status === "fails" ? "failed_check" : null });
  };
  for (const d of sem.derived || []) addCalc(d, "Derived outcome", d.kind === "calculation" ? "calculated from" : "defined from", d.meaning || "", d.expression);
  for (const m of sem.metrics || []) addCalc(m, "Metric", "measured on", m.definition || "", m.sql);
  return { built: "discover-semantics", terms };
}
function discoverVocabulary() {
  const ont = readJson(D("ontology.json"), null);
  if (!ont) return null;
  const classes = (ont.classes || []).map((c) => ({ c, table: c.metadata?.inferred_from ? stripPrefix(c.metadata.inferred_from) : null }));
  const classOf = new Map(classes.filter((x) => x.table).map((x) => [x.table, x.c.label || x.c.name]));
  const via = ((ont.properties || []).find((p) => p.type === "object") || {}).name || "references";
  const terms = classes.map(({ c, table }) => {
    const t = SCHEMA.find((x) => x.name === table);
    const to = new Set();
    for (const j of joins) {
      if (j.origin !== "declared" && j.status === "candidate") continue;
      const child = j.from.split(".")[0], parent = j.to.split(".")[0];
      if (child === table && parent !== table && classOf.has(parent)) to.add(classOf.get(parent));
    }
    return { class: c.name, term: c.label || c.name, definition: c.comment || "", category: "Ontology class", table, rows: t ? t.rows : null, documents: null,
      fields: (t ? t.columns : []).map((col) => ({ property: col.name, column: `${table}.${col.name}`, meaning: col.type, examples: [] })),
      relates: to.size ? [{ via, to: [...to] }] : [] };
  });
  return { built: "discover", terms };
}
// The layout: app/data/graph_layout.json, else computed here from the graph (build/layout.js).
const graphLayout = readJson(path.join(DATA, "graph_layout.json"), null) || (graph.nodes.length ? layoutGraph(graph, glossary) : null);
const mapData = fs.existsSync(path.join(DATA, "map.json")) ? readJson(path.join(DATA, "map.json")) : null;

// ---------------------------------------------------------------- database facts
let SCHEMA = null; // [{name, rows, comment, pk, columns:[{name,type}]}]
let PG_ENGINE = "PostgreSQL";
async function loadSchema() {
  PG_ENGINE = `PostgreSQL ${String((await q("select current_setting('server_version') v"))[0].v).split(/[ .]/)[0]}`;
  const cols = await q(`select c.table_name t, c.column_name c, c.data_type ty from information_schema.columns c where c.table_schema = 'public' order by c.table_name, c.ordinal_position`);
  const tabs = await q(`select c.relname t, obj_description(c.oid) cm from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
  const pks = await q(`select tc.table_name t, string_agg(k.column_name, ',' order by k.ordinal_position) cols from information_schema.table_constraints tc
    join information_schema.key_column_usage k using (constraint_name, table_schema) where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema='public' group by 1`);
  const exact = {};
  for (const t of tabs) exact[t.t] = (await q(`select count(*)::int n from ${t.t}`))[0].n;
  SCHEMA = tabs.map((t) => ({
    name: t.t, rows: exact[t.t], comment: t.cm, pk: (pks.find((p) => p.t === t.t) || {}).cols?.split(",") || [],
    columns: cols.filter((c) => c.t === t.t).map((c) => ({ name: c.c, type: c.ty })),
  })).sort((a, b) => b.rows - a.rows);
}
const schemaText = () => SCHEMA.map((t) => `- ${t.name} (${t.rows} rows${t.pk.length ? `, key ${t.pk.join("+")}` : ""}): ${t.columns.map((c) => `${c.name} ${c.type}`).join(", ")}`).join("\n");

// SSA state codes (BENE_STATE_CD / SP_STATE_CODE) with a centroid for the map.
const STATES = {
  1: ["Alabama", "AL", 32.8, -86.8], 2: ["Alaska", "AK", 64.2, -149.5], 3: ["Arizona", "AZ", 34.2, -111.7], 4: ["Arkansas", "AR", 34.9, -92.4],
  5: ["California", "CA", 37.2, -119.5], 6: ["Colorado", "CO", 39.0, -105.5], 7: ["Connecticut", "CT", 41.6, -72.7], 8: ["Delaware", "DE", 39.0, -75.5],
  9: ["District of Columbia", "DC", 38.9, -77.0], 10: ["Florida", "FL", 28.1, -82.4], 11: ["Georgia", "GA", 32.7, -83.4], 12: ["Hawaii", "HI", 20.8, -156.3],
  13: ["Idaho", "ID", 44.4, -114.6], 14: ["Illinois", "IL", 40.0, -89.2], 15: ["Indiana", "IN", 39.9, -86.3], 16: ["Iowa", "IA", 42.1, -93.5],
  17: ["Kansas", "KS", 38.5, -98.4], 18: ["Kentucky", "KY", 37.5, -85.3], 19: ["Louisiana", "LA", 31.1, -92.0], 20: ["Maine", "ME", 45.3, -69.2],
  21: ["Maryland", "MD", 39.0, -76.8], 22: ["Massachusetts", "MA", 42.3, -71.8], 23: ["Michigan", "MI", 44.3, -85.4], 24: ["Minnesota", "MN", 46.3, -94.3],
  25: ["Mississippi", "MS", 32.7, -89.7], 26: ["Missouri", "MO", 38.4, -92.5], 27: ["Montana", "MT", 47.0, -109.6], 28: ["Nebraska", "NE", 41.5, -99.8],
  29: ["Nevada", "NV", 39.3, -116.6], 30: ["New Hampshire", "NH", 43.7, -71.6], 31: ["New Jersey", "NJ", 40.2, -74.7], 32: ["New Mexico", "NM", 34.4, -106.1],
  33: ["New York", "NY", 42.9, -75.5], 34: ["North Carolina", "NC", 35.6, -79.4], 35: ["North Dakota", "ND", 47.5, -100.5], 36: ["Ohio", "OH", 40.3, -82.8],
  37: ["Oklahoma", "OK", 35.6, -97.5], 38: ["Oregon", "OR", 43.9, -120.6], 39: ["Pennsylvania", "PA", 40.9, -77.8], 40: ["Puerto Rico", "PR", 18.2, -66.5],
  41: ["Rhode Island", "RI", 41.7, -71.5], 42: ["South Carolina", "SC", 33.9, -80.9], 43: ["South Dakota", "SD", 44.4, -100.2], 44: ["Tennessee", "TN", 35.9, -86.4],
  45: ["Texas", "TX", 31.5, -99.3], 46: ["Utah", "UT", 39.3, -111.7], 47: ["Vermont", "VT", 44.0, -72.7], 48: ["Virgin Islands", "VI", 18.3, -64.9],
  49: ["Virginia", "VA", 37.5, -78.8], 50: ["Washington", "WA", 47.4, -120.5], 51: ["West Virginia", "WV", 38.6, -80.6], 52: ["Wisconsin", "WI", 44.6, -89.8],
  53: ["Wyoming", "WY", 43.0, -107.5],
};
const stateName = (c) => (STATES[c] ? STATES[c][0] : `State code ${c}`);

// ---------------------------------------------------------------- executive findings
// Each finding is a question the team would ask, answered by a query on the live database.
const COST = "(y.inpatient_medicare_reimbursement + y.outpatient_medicare_reimbursement + y.carrier_medicare_reimbursement)";
const fmt = (n) => Number(n).toLocaleString("en-US");
const usd = (n) => `$${fmt(Math.round(n))}`;
const usdM = (n) => `$${(n / 1e6).toFixed(1)}M`;
const pctOf = (a, b) => `${(100 * a / Math.max(1, b)).toFixed(1)}%`;
async function alerts() {
  const conc = (await q(`with b as (select ${COST} tot from beneficiary_years y where y.year = 2009), r as (select tot, ntile(10) over (order by tot desc) d from b)
    select (select count(*)::int from b) n, round(sum(tot) filter (where d = 1))::float top, round(sum(tot) filter (where d > 5))::float bottom, round(sum(tot))::float total from r`))[0];
  const re = (await q(`with a as (select beneficiary_id, drg_code, discharge_date, lead(admission_date) over (partition by beneficiary_id order by admission_date) nxt from inpatient_claims where discharge_date is not null)
    select count(*)::int stays, count(*) filter (where nxt - discharge_date between 0 and 30)::int re30, count(distinct beneficiary_id) filter (where nxt - discharge_date between 0 and 30)::int bene from a`))[0];
  const cond = await q(`with c as (select beneficiary_year_id, count(*)::int n from beneficiary_year_conditions group by 1)
    select least(coalesce(c.n, 0), 8) k, count(*)::int bene, avg(${COST})::float avg from beneficiary_years y left join c on c.beneficiary_year_id = y.id where y.year = 2009 group by 1 order by 1`);
  const noPartD = (await q(`select count(*)::int n, count(distinct p.beneficiary_id)::int bene, (select count(*)::int from prescription_drug_events) total, coalesce(sum(p.total_rx_cost_amount), 0)::float cost
    from prescription_drug_events p join beneficiary_years y on y.beneficiary_id = p.beneficiary_id and y.year = extract(year from p.service_date)::int where y.part_d_coverage_months = 0`))[0];
  const zero = (await q(`select count(*)::int n, count(*) filter (where claim_payment_amount = 0)::int zero from inpatient_claims`))[0];
  const none = cond[0], many = cond[cond.length - 1];
  return [
    { level: "critical", title: "A tenth of beneficiaries drive most of the spend", value: pctOf(conc.top, conc.total),
      detail: `of 2009 Medicare reimbursement (inpatient, outpatient and physician) goes to the top 10% of beneficiaries, ${usdM(conc.top)} of ${usdM(conc.total)}. The bottom half of ${fmt(conc.n)} beneficiaries account for ${pctOf(conc.bottom, conc.total)}.`,
      source: "beneficiary_years", question: "The top 10% of beneficiaries account for most of 2009 reimbursement. Who are they: which chronic conditions, ESRD status, age and inpatient use do they share, and how much of their cost is inpatient versus physician?" },
    { level: "high", title: "Repeat admissions within 30 days", value: pctOf(re.re30, re.stays),
      detail: `${fmt(re.re30)} of ${fmt(re.stays)} inpatient stays are followed by another admission within 30 days of discharge, across ${fmt(re.bene)} beneficiaries.`,
      source: "inpatient_claims", question: "Which DRGs and diagnoses are most often followed by a readmission within 30 days, and which chronic conditions do those beneficiaries have?" },
    { level: "high", title: "Cost climbs with every chronic condition", value: `${Math.round(many.avg / Math.max(1, none.avg))}×`,
      detail: `A beneficiary with no flagged chronic condition costs ${usd(none.avg)} a year in 2009; with ${many.k} or more it is ${usd(many.avg)}. ${fmt(many.bene)} beneficiaries sit in the top group.`,
      source: "beneficiary_year_conditions · beneficiary_years", question: "How does annual cost change with the number of chronic conditions, and which condition combinations are the most expensive?" },
    { level: "medium", title: "Drug fills outside Part D coverage", value: fmt(noPartD.n),
      detail: `${fmt(noPartD.n)} of ${fmt(noPartD.total)} prescription fills (${usdM(noPartD.cost)}) fall in a year when the beneficiary has no Part D coverage months, across ${fmt(noPartD.bene)} beneficiaries. ${fmt(zero.zero)} of ${fmt(zero.n)} inpatient claims are also paid $0.`,
      source: "prescription_drug_events · beneficiary_years · inpatient_claims", question: "Which beneficiaries have prescription drug fills in a year with zero Part D coverage months, and is there a pattern by state or by plan type?" },
  ];
}

// ---------------------------------------------------------------- the map
async function stateTable(year) {
  const rows = await q(`select b.state_code sc, count(*)::int bene, avg(${COST})::float cost, avg(case when y.esrd then 1 else 0 end)::float esrd,
      avg(y.hmo_coverage_months)::float hmo, count(*) filter (where b.death_date is not null and extract(year from b.death_date) = $1)::int deaths
    from beneficiaries b join beneficiary_years y on y.beneficiary_id = b.id and y.year = $1 group by 1 order by 2 desc`, [year]);
  const conds = await q(`select b.state_code sc, avg(c.n)::float conds from beneficiaries b join beneficiary_years y on y.beneficiary_id = b.id and y.year = $1
    left join (select beneficiary_year_id, count(*)::int n from beneficiary_year_conditions group by 1) c on c.beneficiary_year_id = y.id group by 1`, [year]);
  const cm = new Map(conds.map((c) => [c.sc, c.conds]));
  return rows.map((r) => ({ ...r, code: r.sc, name: stateName(r.sc), abbr: (STATES[r.sc] || [])[1] || String(r.sc), lat: (STATES[r.sc] || [])[2] ?? null, lon: (STATES[r.sc] || [])[3] ?? null, conds: cm.get(r.sc) ?? 0 }));
}
async function stateDetail(code, year) {
  const [t] = (await stateTable(year)).filter((s) => s.sc === code);
  if (!t) return null;
  const cond = await q(`select cc.name, count(*)::int n from beneficiary_year_conditions bc join beneficiary_years y on y.id = bc.beneficiary_year_id and y.year = $2
    join beneficiaries b on b.id = y.beneficiary_id and b.state_code = $1 join chronic_conditions cc on cc.id = bc.chronic_condition_id group by 1 order by 2 desc limit 6`, [code, year]);
  const [ip] = await q(`select count(*)::int n, avg(c.claim_payment_amount)::float avg from inpatient_claims c join beneficiaries b on b.id = c.beneficiary_id and b.state_code = $1 where extract(year from c.admission_date) = $2`, [code, year]);
  const drg = await q(`select c.drg_code, count(*)::int n, avg(c.claim_payment_amount)::float avg from inpatient_claims c join beneficiaries b on b.id = c.beneficiary_id and b.state_code = $1 where extract(year from c.admission_date) = $2 group by 1 order by 2 desc limit 5`, [code, year]);
  const [rx] = await q(`select count(*)::int n, coalesce(sum(p.total_rx_cost_amount), 0)::float cost from prescription_drug_events p join beneficiaries b on b.id = p.beneficiary_id and b.state_code = $1 where extract(year from p.service_date) = $2`, [code, year]);
  const total = (await q(`select count(*)::int n from beneficiaries`))[0].n;
  return { ...t, year, share: t.bene / total, conditions: cond, inpatient: ip, drgs: drg, rx };
}

// ---------------------------------------------------------------- agent
const tools = [
  { name: "query_database",
    description: "Run one read-only PostgreSQL SELECT on the Medicare claims database (CMS DE-SynPUF extract: synthetic beneficiaries and their inpatient, outpatient, physician (carrier) and Part D drug claims, 2008-2010). Returns up to 200 rows.",
    input_schema: { type: "object", properties: { sql: { type: "string", description: "A single SELECT or WITH statement." } }, required: ["sql"] } },
  { name: "discover_process",
    description: "A process ASCEND Discover mined from the database's event dates (for example the inpatient stay: admission, claim start, claim end, discharge): start and end activities, variants, transitions. Pass nothing to list the processes.",
    input_schema: { type: "object", properties: { object_type: { type: "string" } } } },
  { name: "discover_rules",
    description: "Business and column rules that hold in the database, each with how many rows it was checked on and how many break it, and the links between tables. Optional table filter.",
    input_schema: { type: "object", properties: { table: { type: "string" } } } },
  { name: "knowledge_graph",
    description: "Look up a table, chronic condition, DRG, diagnosis code, procedure, drug, state, process or rule in the knowledge graph and return its connections.",
    input_schema: { type: "object", properties: { entity: { type: "string" } }, required: ["entity"] } },
  { name: "glossary",
    description: "The Medicare claims vocabulary: business terms (DRG, HCPCS, Part D, coinsurance, ...) with definitions and the tables and columns that hold them. Pass a term to filter.",
    input_schema: { type: "object", properties: { term: { type: "string" } } } },
].map((t) => ({ ...t, eager_input_streaming: true }));

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
async function runTool(name, input) {
  switch (name) {
    case "query_database": {
      const sql = str(input?.sql);
      if (!sql) return { error: 'missing "sql"' };
      if (!/^\s*(select|with)\b/i.test(sql)) return { error: "Only SELECT or WITH queries are allowed." };
      try { const r = await readOnly(sql, 200); return { row_count: r.total, columns: r.columns, rows: r.rows, truncated: r.total > 200 }; } catch (e) { return { error: e.message }; }
    }
    case "discover_process": {
      const t = str(input?.object_type);
      if (!t) return { processes };
      const p = processDetail(t);
      if (!p) return { error: "unknown object type", known: processes.map((x) => x.type) };
      const { cases_list, ...rest } = p;
      return { ...rest, variants: rest.variants.slice(0, 8).map((v) => ({ count: v.count, path: v.sequence.join(" > ").slice(0, 800) })) };
    }
    case "discover_rules": {
      const t = str(input?.table);
      const list = t ? rules.filter((r) => JSON.stringify(r).includes(t)) : rules;
      return { rules: list.slice(0, 120), total: list.length, links: joins };
    }
    case "knowledge_graph": {
      const hit = findNodes(input?.entity, 5)[0];
      if (!hit) return { error: "no match" };
      const g = neighbourhood(hit.id, 12);
      const label = (id) => byId.get(id)?.label || id;
      return { entity: hit, connections: g.edges.map((e) => `${label(e.s)} -[${e.type}]-> ${label(e.t)}`), more: g.hidden };
    }
    case "glossary": {
      const t = (str(input?.term) || "").toLowerCase();
      return { terms: (VOCAB?.terms || []).filter((g) => !t || JSON.stringify(g).toLowerCase().includes(t)).slice(0, 40) };
    }
    default: return { error: `unknown tool ${name}` };
  }
}

const SYSTEM = () => `You are Ask Discover, the assistant for a health-plan analytics team. You answer about Medicare beneficiaries, their chronic conditions, their inpatient, outpatient, physician and prescription-drug claims and what they cost.

Your evidence:
- The live claims database (query_database): ${DB_NAME}, CMS DE-SynPUF data, the synthetic Medicare public-use files. ${fmt(SCHEMA.find((t) => t.name === "beneficiaries")?.rows || 0)} synthetic beneficiaries, 2008 to 2010. These are not real patients. Money is in US dollars.
- ASCEND Discover's mined processes and links (discover_process, discover_rules), and the rules that hold in the data, each checked on every row it applies to (discover_rules).
- The knowledge graph (knowledge_graph) and the vocabulary (glossary).

How to answer:
- Look before you answer. Every number comes from a tool result in this conversation.
- First line: the answer, as an outcome, in one sentence, in bold.
- Then 2 to 4 short bullets of evidence. End each bullet with its source in brackets, e.g. [beneficiary_years], [inpatient_claims], [Discover: inpatient stay].
- Last line: "Action:" and one recommended next step, with who should own it if that is clear.
- At most 120 words. No headings, no tables, no preamble.
- If the data cannot answer, say what is missing.
- Attribute links, and rules whose "by" is "discover", to ASCEND Discover. Rules whose "by" is "checked" were written by the team and checked on every row: say they hold in the data, with their exception counts, never that Discover mined them. Never name the libraries or engines behind it, and never quote confidence or agreement percentages for rules.

Facts to use:
- beneficiary_years has one row per beneficiary per year (2008-2010) with the year's reimbursement by service (inpatient, outpatient, carrier = physician), beneficiary responsibility and coverage months (part_a, part_b, hmo, part_d). Total Medicare cost of a beneficiary-year = inpatient + outpatient + carrier reimbursement.
- beneficiary_year_conditions has one row per chronic condition flagged in a beneficiary-year (condition names in chronic_conditions).
- Claim tables carry dates, payments and codes: ICD-9 diagnoses and procedures in the *_diagnoses and *_procedures tables, HCPCS in outpatient_claim_hcpcs and carrier_claim_lines, DRG in inpatient_claims.drg_code, NDC in prescription_drug_events.product_service_id.
- state_code is the SSA state code (5 California, 10 Florida, 33 New York, 45 Texas, 39 Pennsylvania, 14 Illinois).

Database schema (PostgreSQL):
${schemaText()}

Joins between tables (declared foreign keys and Discover's links):
${joins.map((j) => `- ${j.from} -> ${j.to}`).join("\n")}`;

const client = claude();
let agentReady = false;
// The agent is ready once AWS credentials resolve; checked again every minute so a fresh `aws sso login` turns it on without a restart.
async function checkAgent() {
  if (!client) { agentReady = false; return; }
  try { await awsCredentials(); agentReady = true; } catch { agentReady = false; }
}
async function ask(history, send) {
  const messages = history.map((m) => ({ role: m.role, content: String(m.content) }));
  const system = [{ type: "text", text: SYSTEM(), cache_control: { type: "ephemeral" } }];
  for (let turn = 0; turn < 14; turn++) {
    const stream = client.messages.stream({ model: MODEL, max_tokens: 16000, thinking: { type: "adaptive" }, system, tools, messages });
    stream.on("text", (delta) => send({ type: "text", text: delta }));
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") { send({ type: "text", text: "\n\n(The model declined this request.)" }); return; }
    if (message.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: message.content }); continue; }
    const uses = message.content.filter((b) => b.type === "tool_use");
    if (uses.length === 0) return;
    if (message.stop_reason === "max_tokens") { send({ type: "text", text: "\n\n(Answer cut off at the output limit.)" }); return; }
    messages.push({ role: "assistant", content: message.content });
    const results = [];
    for (const u of uses) {
      send({ type: "tool", name: u.name, input: u.input });
      let out;
      try { out = await runTool(u.name, u.input); } catch (e) { out = { error: String(e.message || e) }; }
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 40000), is_error: Boolean(out?.error) });
      send({ type: "tool_done", name: u.name, ok: !out?.error, rows: out?.row_count });
    }
    messages.push({ role: "user", content: results });
    send({ type: "break" });
  }
  send({ type: "text", text: "\n\n(Stopped after the maximum number of steps.)" });
}

// ---------------------------------------------------------------- HTTP
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ttl": "text/turtle; charset=utf-8", ".pdf": "application/pdf", ".json": "application/json" };
const sendJson = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
const IDENT = /^[a-z_][a-z0-9_]*$/;
const cache = new Map();
const once = async (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
// A part of a page that fails is left empty, not the whole page. A table this database does not
// have (PostgreSQL error 42P01) is final, so that answer is kept; any other failure is tried again.
const failed = new Set();
const soft = async (name, fn, empty) => {
  try { return await fn(); } catch (e) {
    if (!failed.has(name)) { failed.add(name); console.error(`${name}: ${e.message}`); }
    if (e.code === "42P01") cache.set(name, Promise.resolve(empty)); else cache.delete(name);
    return empty;
  }
};

const routes = {
  "/api/overview": async () => {
    const totalRows = SCHEMA.reduce((a, t) => a + t.rows, 0);
    // The findings below read the DE-SynPUF tables; on a database without them each part is left empty.
    const [pop] = await soft("population", () => once("population", () => q(`select count(*)::int bene, count(*) filter (where death_date is not null)::int died, min(sample_number)::int sample from beneficiaries`)), [{}]);
    const spend = await soft("spend", () => once("spend", () => q(`select y.year, round(sum(inpatient_medicare_reimbursement))::float ip, round(sum(outpatient_medicare_reimbursement))::float op,
      round(sum(carrier_medicare_reimbursement))::float car, count(*)::int bene from beneficiary_years y group by 1 order by 1`)), []);
    const rx = await soft("rx", () => once("rx", () => q(`select extract(year from service_date)::int as year, count(*)::int fills, round(sum(total_rx_cost_amount))::float cost from prescription_drug_events where extract(year from service_date) between 2008 and 2010 group by 1 order by 1`)), []);
    const byConds = await soft("byconds", () => once("byconds", () => q(`with c as (select beneficiary_year_id, count(*)::int n from beneficiary_year_conditions group by 1)
      select least(coalesce(c.n, 0), 8) k, count(*)::int bene, avg(${COST})::float avg from beneficiary_years y left join c on c.beneficiary_year_id = y.id where y.year = 2009 group by 1 order by 1`)), []);
    const claims = SCHEMA.filter((t) => ["inpatient_claims", "outpatient_claims", "carrier_claims", "prescription_drug_events"].includes(t.name)).reduce((a, t) => a + t.rows, 0);
    return {
      agent: { ready: agentReady },
      package: { database: DB_NAME, run: PACKAGE.run_name, graph: GRAPH_BY },
      sources: { tables: SCHEMA.length, rows: totalRows, pdf: 0 },
      discover: { processes_by: PROCS_BY, processes: processes.length, cases: processes.reduce((a, p) => a + p.cases, 0), rules: rules.length, rules_by: RULES_BY, links: joins.filter((j) => j.origin === "discover").length, joins: joins.length, declared: joins.filter((j) => j.origin === "declared").length },
      graph: { nodes: (graphLayout || graph).nodes.length, edges: (graphLayout || graph).edges.length, concepts: VOCAB?.terms?.length || 0 },
      population: { ...pop, claims },
      counts: Object.fromEntries(SCHEMA.map((t) => [t.name, t.rows])),
      alerts: await soft("alerts", () => once("alerts", alerts), []),
      spend, rx, byConds,
    };
  },
  "/api/sources": async () => ({
    database: { engine: PG_ENGINE, name: DB_NAME, tables: SCHEMA.map(({ name, rows, comment, pk, columns }) => ({ name, rows, comment, pk, columns: columns.length })) },
    documents: [],
  }),
  "/api/table": async (u) => {
    const name = u.searchParams.get("name") || "";
    const t = SCHEMA.find((x) => x.name === name);
    if (!t || !IDENT.test(name)) return [404, { error: "unknown table" }];
    const order = t.pk.length ? `order by ${t.pk.map((k) => `${k} desc`).join(", ")}` : "";
    const rows = await q(`select * from ${name} ${order} limit 200`);
    for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === "string" && v.length > 240) r[k] = v.slice(0, 240) + "…";
    return { ...t, data: rows };
  },
  "/api/states": async (u) => {
    const year = Number(u.searchParams.get("year")) || 2009;
    return { year, states: await once(`states${year}`, () => stateTable(year)) };
  },
  "/api/state": async (u) => (await stateDetail(Number(u.searchParams.get("code")), Number(u.searchParams.get("year")) || 2009)) || [404, { error: "unknown state" }],
  "/api/processes": async () => ({ processes, summary: optimization.summary }),
  "/api/process": async (u) => processDetail(u.searchParams.get("type") || "") || [404, { error: "unknown process" }],
  "/api/rules": async () => ({ rules, by: RULES_BY, joins, decisions: decisions.meaning?.tables || [] }),
  "/api/graph": async (u) => {
    const id = u.searchParams.get("id");
    const s = u.searchParams.get("q");
    if (s && !id) return { matches: findNodes(s, 12) };
    return neighbourhood(id || (graph.nodes.find((n) => n.kind === "table" && /beneficiaries$/.test(n.label)) || graph.nodes[0] || {}).id) || [404, { error: "unknown node" }];
  },
  "/api/glossary": async () => VOCAB || { terms: [] },
  "/api/labels": async () => labels,
  "/api/graph/full": async () => graphLayout || [404, { error: "layout not built" }],
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === "GET" && url.pathname === "/api/map") {
      if (!mapData) return sendJson(res, 404, { error: "map not built" });
      res.writeHead(200, { "Content-Type": TYPES[".json"], "Cache-Control": "max-age=600" });
      return res.end(JSON.stringify(mapData));
    }
    if (req.method === "GET" && routes[url.pathname]) {
      const out = await routes[url.pathname](url);
      return Array.isArray(out) ? sendJson(res, out[0], out[1]) : sendJson(res, 200, out);
    }
    if (req.method === "GET" && url.pathname === "/ontology.ttl") {
      // The ontology: app/data/ontology.ttl, else Discover's own (ontology.ttl in the run).
      const p = [path.join(DATA, "ontology.ttl"), D("ontology.ttl")].find((f) => fs.existsSync(f));
      if (!p) return sendJson(res, 404, { error: "ontology not built" });
      res.writeHead(200, { "Content-Type": TYPES[".ttl"], "Content-Disposition": `attachment; filename=${DB_NAME}_ontology.ttl` });
      return res.end(fs.readFileSync(p));
    }
    if (req.method === "POST" && url.pathname === "/api/ask") {
      let body = "";
      for await (const chunk of req) { body += chunk; if (body.length > 200000) break; }
      const { messages } = JSON.parse(body || "{}");
      if (!Array.isArray(messages) || !messages.length) return sendJson(res, 400, { error: "messages required" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      if (!client) { send({ type: "error", message: "Claude is not configured: set AWS_PROFILE, AWS_REGION and BEDROCK_SONNET_MODEL in Discovery's .env." }); return res.end(); }
      try { await ask(messages.slice(-12), send); send({ type: "done" }); } catch (err) {
        let msg = err instanceof Anthropic.APIError ? `Claude error ${err.status ?? ""}: ${err.message}` : String(err.message || err);
        if (/sso|token|credential/i.test(msg)) msg = "The agent needs an AWS sign-in. Run `aws sso login --profile forge` in a terminal, then ask again.";
        console.error(msg); send({ type: "error", message: msg });
      }
      return res.end();
    }
    const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(HERE, "public", rel);
    if (!file.startsWith(path.resolve(HERE, "public") + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: String(err.message || err) }); else res.end();
  }
});

loadSchema().then(async () => {
  if (!joins) { joins = await buildJoins(); console.log(`joins: measured on the database (${joins.length}); the package has no joins.json`); }
  if (!VOCAB) { VOCAB = semanticsVocabulary(); if (VOCAB) VOCAB_SOURCE = "Discover's semantics (semantics/semantics.json)"; }
  if (!VOCAB) { VOCAB = discoverVocabulary(); if (VOCAB) VOCAB_SOURCE = "Discover's ontology (ontology.json)"; }
  await checkAgent();
  setInterval(checkAgent, 60e3).unref();
  routes["/api/overview"]().catch((e) => console.error("overview:", e.message)); // warm the cache
}).then(() => server.listen(PORT, "127.0.0.1", () => {
  console.log(`ASCEND Discover · Medicare claims  http://127.0.0.1:${PORT}`);
  console.log(`package: ${PACKAGE.root}${PACKAGE.runs.length > 1 ? ` · runs: ${PACKAGE.runs.join(", ")}` : ""}`);
  console.log(`run: ${DISCOVER_OUT} · built data: ${fs.existsSync(DATA) ? DATA : "none (Discover's own output)"}`);
  console.log(`database: ${DB_NAME}, ${SCHEMA.length} tables · Discover: ${processes.length} processes, ${rules.length} rules · graph (${GRAPH_BY === "built" ? "built" : "Discover's"}): ${graph.nodes.length} nodes`);
  console.log(`vocabulary: ${VOCAB ? `${VOCAB.terms.length} terms from ${VOCAB_SOURCE}` : "none"}`);
  console.log(`Ask Discover: ${client ? (agentReady ? `Claude on Amazon Bedrock (${process.env.AWS_REGION})` : "configured, AWS sign-in needed (aws sso login --profile forge)") : "OFF"}`);
})).catch((e) => { console.error("Database not reachable:", e.message); process.exit(1); });
