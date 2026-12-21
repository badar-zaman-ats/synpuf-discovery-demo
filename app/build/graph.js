// Knowledge graph for the Medicare claims database, from the live Postgres database and Discover's output.
//
//   node build/graph.js     -> data/graph.json
//
// Run after build/rules.js, build/processes.js and build/labels.js (the graph links their rules and
// processes). Every count is a query result; every edge carries `via`, the table.column(s) behind it.
// Node kinds: dataset, table, column, condition, drg, diagnosis, service, drug, state, provider,
// physician, beneficiary, process, rule.
const path = require("path");
const { DATA, DISCOVER_OUT, q, pool, readJson, writeJson } = require("../common");
const N = require("./lib/names");

const TOP = { drg: 60, dx: 150, service: 60, drug: 60, provider: 400, physician: 400, beneficiary: 250 };
const strip = (s) => String(s).replace(/synpuf_db__/g, "");
const num = (n) => Number(n).toLocaleString("en-US");
const usd = (n) => "$" + Math.round(Number(n)).toLocaleString("en-US");
const pct = (x, d = 1) => (100 * x).toFixed(d) + "%";
const T = Date.now();
const log = (m) => console.log(`[${((Date.now() - T) / 1000).toFixed(0)}s] ${m}`);

// The columns shown as nodes (the ones that carry meaning); columns Discover's rules mention are added.
const COLUMNS = {
  beneficiaries: ["id", "desynpuf_id", "birth_date", "death_date", "sex_code", "race_code", "state_code", "county_code"],
  beneficiary_years: ["id", "beneficiary_id", "year", "esrd", "part_a_coverage_months", "part_b_coverage_months", "hmo_coverage_months", "part_d_coverage_months",
    "inpatient_medicare_reimbursement", "outpatient_medicare_reimbursement", "carrier_medicare_reimbursement"],
  beneficiary_year_conditions: ["beneficiary_year_id", "chronic_condition_id"],
  chronic_conditions: ["id", "name"],
  inpatient_claims: ["id", "claim_id", "beneficiary_id", "admission_date", "discharge_date", "drg_code", "provider_number", "claim_payment_amount", "utilization_day_count", "admitting_diagnosis_code"],
  inpatient_claim_diagnoses: ["inpatient_claim_id", "icd9_code"],
  outpatient_claims: ["id", "beneficiary_id", "claim_from_date", "claim_thru_date", "claim_payment_amount", "provider_number"],
  outpatient_claim_diagnoses: ["outpatient_claim_id", "icd9_code"],
  outpatient_claim_hcpcs: ["outpatient_claim_id", "hcpcs_code"],
  carrier_claims: ["id", "beneficiary_id", "claim_from_date", "claim_thru_date"],
  carrier_claim_diagnoses: ["carrier_claim_id", "icd9_code"],
  carrier_claim_lines: ["carrier_claim_id", "hcpcs_code", "allowed_charge_amount", "nch_payment_amount", "performing_physician_npi", "line_diagnosis_code"],
  prescription_drug_events: ["beneficiary_id", "service_date", "product_service_id", "total_rx_cost_amount", "patient_pay_amount", "days_supply"],
};

(async () => {
  const nodes = new Map(), edges = [], edgeKeys = new Set();
  const node = (id, kind, label, props = {}) => {
    if (!nodes.has(id)) nodes.set(id, { id, kind, label, props: Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && v !== undefined && v !== "")) });
    return id;
  };
  const edge = (s, t, type, via) => {
    const k = `${s}|${t}|${type}`;
    if (!nodes.has(s) || !nodes.has(t) || s === t || edgeKeys.has(k)) return;
    edgeKeys.add(k); edges.push({ s, t, type, via });
  };

  // ------------------------------------------------------------------ tables, columns, foreign keys
  const tabs = await q(`select c.relname t, obj_description(c.oid) cm from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  const cols = await q(`select c.table_name t, c.column_name c, c.data_type ty, col_description(format('%I', c.table_name)::regclass, c.ordinal_position) d from information_schema.columns c where c.table_schema = 'public' order by 1, c.ordinal_position`);
  const stats = await q(`select tablename t, attname c, n_distinct nd, null_frac nf from pg_stats where schemaname = 'public'`);
  const statOf = Object.fromEntries(stats.map((s) => [`${s.t}.${s.c}`, s]));
  const rows = {};
  for (const t of tabs) rows[t.t] = (await q(`select count(*)::bigint n from "${t.t}"`))[0].n;
  const total = Object.values(rows).reduce((a, b) => a + b, 0);
  const joins = readJson(path.join(DATA, "joins.json"), []);
  const fks = joins.filter((j) => j.origin === "declared");
  const refBy = {};
  for (const j of fks) (refBy[j.to.split(".")[0]] ||= []).push(j.from.split(".")[0]);

  node("dataset:synpuf", "dataset", "CMS DE-SynPUF Medicare claims (1 GB extract)", {
    description: "A 1 GB extract of CMS DE-SynPUF sample 2: synthetic Medicare claims, 2008-2010. No real patients. Loaded into PostgreSQL (synpuf_1gb) in 15 normalized tables.",
    source: "CMS Data Entrepreneurs' Synthetic Public Use File (DE-SynPUF)", beneficiaries: rows.beneficiaries, tables: tabs.length, rows: total, declared_foreign_keys: fks.length, period: "2008-2010", synthetic: "yes",
  });
  for (const t of tabs) {
    node(`table:${t.t}`, "table", t.t, { rows: rows[t.t], description: t.cm, columns: cols.filter((c) => c.t === t.t).length, referenced_by: [...new Set(refBy[t.t] || [])].join(", ") });
    edge("dataset:synpuf", `table:${t.t}`, "HAS_TABLE", "synpuf_1gb schema");
  }
  for (const j of fks) edge(`table:${j.from.split(".")[0]}`, `table:${j.to.split(".")[0]}`, "REFERENCES", `${j.from} -> ${j.to} (${num(j.matched)} of ${num(j.rows)} rows resolve)`);

  // Columns Discover's rules mention join the curated list.
  const discoverRules = ((readJson(path.join(DISCOVER_OUT, "ir", "ir.json"), { rule_set: { rules: [] } }).rule_set || {}).rules || []);
  const checked = (readJson(path.join(DATA, "rules.json"), { rule_set: { rules: [] } }).rule_set.rules || []);
  const wanted = new Set(Object.entries(COLUMNS).flatMap(([t, cs]) => cs.map((c) => `${t}.${c}`)));
  for (const r of [...discoverRules, ...checked]) for (const c of r.scope?.columns || []) wanted.add(strip(c));
  const colInfo = Object.fromEntries(cols.map((c) => [`${c.t}.${c.c}`, c]));
  for (const key of [...wanted].sort()) {
    const c = colInfo[key]; if (!c) continue;
    const [t, name] = key.split("."), s = statOf[key];
    const distinct = s ? (s.nd < 0 ? Math.round(-s.nd * rows[t]) : s.nd) : null;
    node(`column:${key}`, "column", key, { table: t, column: name, type: c.ty, description: c.d, rows: rows[t], null_share: s ? pct(s.nf) : null, distinct_values_estimate: distinct });
    edge(`table:${t}`, `column:${key}`, "HAS_COLUMN", key);
  }
  log(`tables ${tabs.length}, columns ${[...nodes.values()].filter((n) => n.kind === "column").length}`);

  // ------------------------------------------------------------------ chronic conditions
  const [allYears] = await q(`select count(*)::int n, avg(inpatient_medicare_reimbursement + outpatient_medicare_reimbursement + carrier_medicare_reimbursement)::float cost from beneficiary_years`);
  const nBen = rows.beneficiaries;
  const cond = await q(`select c.id, c.name, c.source_column, count(*)::int yrs, count(distinct y.beneficiary_id)::int bens,
      avg(y.inpatient_medicare_reimbursement + y.outpatient_medicare_reimbursement + y.carrier_medicare_reimbursement)::float cost
    from chronic_conditions c join beneficiary_year_conditions bc on bc.chronic_condition_id = c.id join beneficiary_years y on y.id = bc.beneficiary_year_id group by 1, 2, 3 order by 1`);
  const condYears = {};
  for (const c of cond) {
    condYears[c.id] = c.yrs;
    node(`condition:${c.id}`, "condition", c.name, {
      flag_column: c.source_column, beneficiary_years_flagged: c.yrs, prevalence_of_beneficiary_years: pct(c.yrs / allYears.n), beneficiaries_ever_flagged: c.bens, share_of_beneficiaries: pct(c.bens / nBen),
      avg_annual_medicare_cost: usd(c.cost), avg_annual_medicare_cost_all_beneficiaries: usd(allYears.cost), cost_vs_average: (c.cost / allYears.cost).toFixed(1) + "x",
      cost_definition: "inpatient + outpatient + physician (carrier) Medicare reimbursement per beneficiary-year",
    });
    edge(`condition:${c.id}`, "table:beneficiary_year_conditions", "RECORDED_IN", "beneficiary_year_conditions.chronic_condition_id");
    edge(`condition:${c.id}`, "table:chronic_conditions", "DEFINED_IN", "chronic_conditions.id");
  }
  log(`conditions ${cond.length}`);

  // ------------------------------------------------------------------ states
  const st = await q(`select b.state_code sc, count(*)::int bens, count(b.death_date)::int deaths from beneficiaries b group by 1 order by 1`);
  const stIp = Object.fromEntries((await q(`select b.state_code sc, count(*)::int n, avg(i.claim_payment_amount)::float avgp from inpatient_claims i join beneficiaries b on b.id = i.beneficiary_id group by 1`)).map((r) => [r.sc, r]));
  const stCar = Object.fromEntries((await q(`select b.state_code sc, count(*)::int n from carrier_claims i join beneficiaries b on b.id = i.beneficiary_id group by 1`)).map((r) => [r.sc, r.n]));
  const stRx = Object.fromEntries((await q(`select b.state_code sc, count(*)::int n from prescription_drug_events i join beneficiaries b on b.id = i.beneficiary_id group by 1`)).map((r) => [r.sc, r.n]));
  for (const s of st) {
    const name = N.STATES[s.sc] || `SSA state code ${s.sc}`;
    node(`state:${s.sc}`, "state", name, { ssa_state_code: s.sc, postal_code: N.POSTAL[s.sc], beneficiaries: s.bens, share_of_beneficiaries: pct(s.bens / nBen), deaths_recorded: s.deaths,
      inpatient_stays: stIp[s.sc]?.n, avg_inpatient_payment: stIp[s.sc] ? usd(stIp[s.sc].avgp) : null, physician_claims: stCar[s.sc], prescription_fills: stRx[s.sc] });
    edge(`state:${s.sc}`, "table:beneficiaries", "HOME_OF", `beneficiaries.state_code = ${s.sc} (${num(s.bens)} beneficiaries)`);
  }
  log(`states ${st.length}`);

  // ------------------------------------------------------------------ DRGs
  const drgs = await q(`select drg_code c, count(*)::int n, avg(claim_payment_amount)::float avgp, sum(claim_payment_amount)::float tot, avg(utilization_day_count)::float days, count(distinct provider_number)::int hosp
    from inpatient_claims where drg_code ~ '^[0-9]{3}$' and drg_code <> '000' group by 1 order by 2 desc, 1 limit ${TOP.drg}`);
  const [ipAll] = await q(`select count(*)::int n, avg(claim_payment_amount)::float avgp from inpatient_claims`);
  for (const d of drgs) {
    node(`drg:${d.c}`, "drg", `DRG ${d.c} (${N.drgGroup(d.c)})`, { code: d.c, group: N.drgGroup(d.c), inpatient_stays: d.n, avg_payment: usd(d.avgp), total_paid: usd(d.tot), avg_utilization_days: d.days.toFixed(1), hospitals: d.hosp,
      avg_payment_vs_all_stays: (d.avgp / ipAll.avgp).toFixed(2) + "x", note: "DRG codes in DE-SynPUF are synthetic: stays are spread almost evenly over the codes, so a code's clinical title is not applied here." });
    edge(`drg:${d.c}`, "table:inpatient_claims", "BILLED_IN", `inpatient_claims.drg_code = ${d.c} (${num(d.n)} stays)`);
  }
  log(`drgs ${drgs.length}`);

  // ------------------------------------------------------------------ diagnoses (ICD-9)
  const dxTop = await q(`with d as (select icd9_code c from inpatient_claim_diagnoses union all select icd9_code from outpatient_claim_diagnoses union all select icd9_code from carrier_claim_diagnoses)
    select c, count(*)::int n from d where c ~ '^([0-9]{3,5}|V[0-9]{2,4}|E[0-9]{3,4})$' group by 1 order by 2 desc, 1 limit ${TOP.dx}`);
  const dxCodes = dxTop.map((d) => d.c);
  const dxBy = {};
  for (const [t, tab] of [["inpatient", "inpatient_claim_diagnoses"], ["outpatient", "outpatient_claim_diagnoses"], ["carrier", "carrier_claim_diagnoses"]])
    for (const r of await q(`select icd9_code c, count(*)::int n from ${tab} where icd9_code = any($1) group by 1`, [dxCodes])) (dxBy[r.c] ||= {})[t] = r.n;
  const dxAll = (await q(`select (select count(*) from inpatient_claim_diagnoses) + (select count(*) from outpatient_claim_diagnoses) + (select count(*) from carrier_claim_diagnoses) n`))[0].n;
  for (const [i, d] of dxTop.entries()) {
    const desc = N.ICD9[d.c], b = dxBy[d.c] || {};
    node(`dx:${d.c}`, "diagnosis", desc ? `${N.icd9Dotted(d.c)} ${desc}` : `ICD-9 ${N.icd9Dotted(d.c)}`, {
      code: d.c, description: desc, chapter: N.icd9Chapter(d.c), mentions: d.n, share_of_all_diagnosis_rows: pct(d.n / dxAll, 2), rank: i + 1,
      inpatient_mentions: b.inpatient, outpatient_mentions: b.outpatient, physician_claim_mentions: b.carrier,
    });
    for (const [t, tab] of [["inpatient", "inpatient_claim_diagnoses"], ["outpatient", "outpatient_claim_diagnoses"], ["carrier", "carrier_claim_diagnoses"]])
      if (b[t]) edge(`dx:${d.c}`, `table:${tab}`, "CODED_IN", `${tab}.icd9_code = ${d.c} (${num(b[t])} rows)`);
  }
  log(`diagnoses ${dxTop.length}`);

  // ------------------------------------------------------------------ HCPCS services
  const hcTop = await q(`with h as (select hcpcs_code c, 1 k, allowed_charge_amount a, nch_payment_amount p from carrier_claim_lines where hcpcs_code is not null
      union all select hcpcs_code, 2, null, null from outpatient_claim_hcpcs where hcpcs_code is not null)
    select c, count(*)::int n, count(*) filter (where k = 1)::int car, count(*) filter (where k = 2)::int outp, sum(a)::float allowed, sum(p)::float paid, avg(a)::float avga from h group by 1 order by 2 desc, 1 limit ${TOP.service}`);
  for (const h of hcTop) {
    const desc = N.HCPCS[h.c];
    node(`svc:${h.c}`, "service", desc ? `${h.c} ${desc}` : `HCPCS ${h.c}`, { code: h.c, description: desc, code_set: N.hcpcsLevel(h.c), line_items: h.n, physician_claim_lines: h.car, outpatient_line_items: h.outp,
      total_allowed_charge: h.car ? usd(h.allowed) : null, total_medicare_payment: h.car ? usd(h.paid) : null, avg_allowed_charge_per_line: h.car ? usd(h.avga) : null });
    if (h.car) edge(`svc:${h.c}`, "table:carrier_claim_lines", "BILLED_IN", `carrier_claim_lines.hcpcs_code = ${h.c} (${num(h.car)} lines)`);
    if (h.outp) edge(`svc:${h.c}`, "table:outpatient_claim_hcpcs", "BILLED_IN", `outpatient_claim_hcpcs.hcpcs_code = ${h.c} (${num(h.outp)} rows)`);
  }
  // The diagnosis each service is most often billed for (physician claim lines carry both).
  const hcDx = await q(`select hcpcs_code h, line_diagnosis_code d, count(*)::int n, sum(count(*)) over (partition by hcpcs_code)::int tot from carrier_claim_lines
    where hcpcs_code = any($1) and line_diagnosis_code = any($2) group by 1, 2`, [hcTop.map((h) => h.c), dxCodes]);
  const byH = {};
  for (const r of hcDx) (byH[r.h] ||= []).push(r);
  for (const [h, list] of Object.entries(byH)) for (const r of list.sort((a, b) => b.n - a.n).slice(0, 2)) if (r.n >= 150)
    edge(`svc:${h}`, `dx:${r.d}`, "BILLED_FOR_DX", `carrier_claim_lines.hcpcs_code + line_diagnosis_code (${num(r.n)} lines)`);
  log(`services ${hcTop.length}`);

  // ------------------------------------------------------------------ drugs (NDC)
  const drugs = await q(`select product_service_id c, count(*)::int n, count(distinct beneficiary_id)::int pts, sum(total_rx_cost_amount)::float cost, avg(total_rx_cost_amount)::float avgc, avg(patient_pay_amount)::float pay, avg(days_supply)::float days
    from prescription_drug_events group by 1 order by 2 desc, 1 limit ${TOP.drug}`);
  for (const d of drugs) {
    node(`ndc:${d.c}`, "drug", `NDC ${N.ndcDashed(d.c)}`, { ndc: d.c, fills: d.n, beneficiaries: d.pts, total_cost: usd(d.cost), avg_cost_per_fill: usd(d.avgc), avg_patient_pay: usd(d.pay), avg_days_supply: d.days.toFixed(0),
      note: "DE-SynPUF carries the National Drug Code only; it has no drug-name file." });
    edge(`ndc:${d.c}`, "table:prescription_drug_events", "DISPENSED_IN", `prescription_drug_events.product_service_id = ${d.c} (${num(d.n)} fills)`);
  }
  log(`drugs ${drugs.length}`);

  // ------------------------------------------------------------------ links between conditions and what they go with
  // Over beneficiary-years: how much more often a flag is set when the diagnosis / DRG appears, than overall.
  const dxCond = await q(`with x as (
      select c.beneficiary_id b, extract(year from c.claim_from_date)::int yr, d.icd9_code code from inpatient_claim_diagnoses d join inpatient_claims c on c.id = d.inpatient_claim_id where d.icd9_code = any($1)
      union select c.beneficiary_id, extract(year from c.claim_from_date)::int, d.icd9_code from outpatient_claim_diagnoses d join outpatient_claims c on c.id = d.outpatient_claim_id where d.icd9_code = any($1)
      union select c.beneficiary_id, extract(year from c.claim_from_date)::int, d.icd9_code from carrier_claim_diagnoses d join carrier_claims c on c.id = d.carrier_claim_id where d.icd9_code = any($1)),
    j as (select y.id yid, x.code from x join beneficiary_years y on y.beneficiary_id = x.b and y.year = x.yr)
    select j.code, bc.chronic_condition_id cid, count(*)::int n from j join beneficiary_year_conditions bc on bc.beneficiary_year_id = j.yid group by 1, 2
    union all select j.code, null, count(*)::int from j group by 1
    union all select '*', bc.chronic_condition_id, count(distinct j.yid)::int from j join beneficiary_year_conditions bc on bc.beneficiary_year_id = j.yid group by 2
    union all select '*', null, count(distinct j.yid)::int from j`, [dxCodes]);
  // Reference rate: the flag's rate among beneficiary-years that have any of these diagnoses (not all years: a year with
  // claims is sicker than a year without, which would flatter every diagnosis).
  const dxBase = Object.fromEntries(dxCond.filter((r) => r.code === "*" && r.cid != null).map((r) => [r.cid, r.n / dxCond.find((x) => x.code === "*" && x.cid == null).n]));
  const dxTot = {}, dxC = {};
  for (const r of dxCond) if (r.code === "*") continue; else if (r.cid == null) dxTot[r.code] = r.n; else (dxC[r.code] ||= []).push(r);
  let dxLinks = 0;
  for (const [code, list] of Object.entries(dxC)) {
    const best = list.map((r) => ({ ...r, share: r.n / dxTot[code], lift: r.n / dxTot[code] / dxBase[r.cid], z: (r.n / dxTot[code] - dxBase[r.cid]) / Math.sqrt(dxBase[r.cid] * (1 - dxBase[r.cid]) / dxTot[code]) })).filter((r) => r.n >= 100 && r.lift >= 2 && r.z >= 4).sort((a, b) => b.lift - a.lift).slice(0, 1);
    for (const r of best) { dxLinks++; edge(`condition:${r.cid}`, `dx:${code}`, "ASSOCIATED_WITH", `beneficiary_year_conditions + claim diagnoses: ${pct(r.share, 0)} of beneficiary-years with this diagnosis carry the flag vs ${pct(dxBase[r.cid], 0)} of years with any of the top ${TOP.dx} diagnoses (${r.lift.toFixed(1)}x)`); if (dxLinks <= 12) log(`   ${code} ${N.ICD9[code] || ''} -> ${nodes.get('condition:' + r.cid).label}: n=${r.n}/${dxTot[code]} lift ${r.lift.toFixed(2)} z ${r.z.toFixed(1)}`); }
  }
  const drgCond = await q(`with j as (select i.drg_code code, y.id yid from inpatient_claims i join beneficiary_years y on y.beneficiary_id = i.beneficiary_id and y.year = extract(year from i.claim_from_date)::int where i.drg_code = any($1))
    select j.code, bc.chronic_condition_id cid, count(*)::int n from j join beneficiary_year_conditions bc on bc.beneficiary_year_id = j.yid group by 1, 2
    union all select j.code, null, count(*)::int from j group by 1`, [drgs.map((d) => d.c)]);
  // Reference rate: the flag's rate over all inpatient stays (each stay's beneficiary-year).
  const stayBase = await q(`select bc.chronic_condition_id cid, count(*)::int n from inpatient_claims i join beneficiary_years y on y.beneficiary_id = i.beneficiary_id and y.year = extract(year from i.claim_from_date)::int
    join beneficiary_year_conditions bc on bc.beneficiary_year_id = y.id group by 1`);
  const [stayN] = await q(`select count(*)::int n from inpatient_claims i join beneficiary_years y on y.beneficiary_id = i.beneficiary_id and y.year = extract(year from i.claim_from_date)::int`);
  const dgBase = Object.fromEntries(stayBase.map((r) => [r.cid, r.n / stayN.n]));
  const dgTot = {}, dgC = {};
  for (const r of drgCond) if (r.cid == null) dgTot[r.code] = r.n; else (dgC[r.code] ||= []).push(r);
  let drgLinks = 0;
  for (const [code, list] of Object.entries(dgC)) {
    const best = list.map((r) => ({ ...r, share: r.n / dgTot[code], lift: r.n / dgTot[code] / dgBase[r.cid], z: (r.n / dgTot[code] - dgBase[r.cid]) / Math.sqrt(dgBase[r.cid] * (1 - dgBase[r.cid]) / dgTot[code]) })).filter((r) => r.n >= 20 && r.lift >= 1.25 && r.z >= 4).sort((a, b) => b.lift - a.lift).slice(0, 1);
    for (const r of best) { drgLinks++; edge(`condition:${r.cid}`, `drg:${code}`, "ASSOCIATED_WITH", `beneficiary_year_conditions + inpatient_claims.drg_code: ${pct(r.share, 0)} of this DRG's stays fall in a beneficiary-year with the flag vs ${pct(dgBase[r.cid], 0)} of all stays (${r.lift.toFixed(1)}x)`); }
  }
  log(`condition links: ${dxLinks} to diagnoses, ${drgLinks} to DRGs`);

  // ------------------------------------------------------------------ hospitals (provider numbers)
  const prov = await q(`with i as (select provider_number p, count(*)::int n, sum(claim_payment_amount)::float tot, avg(claim_payment_amount)::float avgp, count(distinct beneficiary_id)::int pts from inpatient_claims group by 1),
      o as (select provider_number p, count(*)::int n from outpatient_claims group by 1)
    select i.p, i.n ip, coalesce(o.n, 0) op, i.tot, i.avgp, i.pts from i left join o on o.p = i.p order by i.n desc, coalesce(o.n, 0) desc, i.p limit ${TOP.provider}`);
  const provDrg = await q(`select provider_number p, drg_code d, count(*)::int n from inpatient_claims where provider_number = any($1) and drg_code = any($2) group by 1, 2`, [prov.map((p) => p.p), drgs.map((d) => d.c)]);
  const pd = {};
  for (const r of provDrg) (pd[r.p] ||= []).push(r);
  for (const p of prov) {
    const sc = /^[0-9]{2}/.test(p.p) ? Number(p.p.slice(0, 2)) : null;
    node(`provider:${p.p}`, "provider", `Hospital ${p.p}`, { provider_number: p.p, inpatient_stays: p.ip, outpatient_claims: p.op, beneficiaries_admitted: p.pts, total_inpatient_paid: usd(p.tot), avg_payment_per_stay: usd(p.avgp),
      state: sc && N.STATES[sc] ? N.STATES[sc] : null, note: "Provider number as in the claims; its first two digits are a state code." });
    if (sc && nodes.has(`state:${sc}`)) edge(`provider:${p.p}`, `state:${sc}`, "LOCATED_IN", `inpatient_claims.provider_number, first two digits = ${sc}`);
    edge(`provider:${p.p}`, "table:inpatient_claims", "BILLS", `inpatient_claims.provider_number = ${p.p} (${p.ip} stays)`);
    for (const r of (pd[p.p] || []).sort((a, b) => b.n - a.n).slice(0, 3)) edge(`provider:${p.p}`, `drg:${r.d}`, "BILLED_FOR", `inpatient_claims.provider_number + drg_code (${r.n} stays)`);
  }
  log(`providers ${prov.length}`);

  // ------------------------------------------------------------------ physicians (NPI on physician claim lines)
  const phys = await q(`select performing_physician_npi p, count(*)::int n, count(distinct carrier_claim_id)::int claims, sum(allowed_charge_amount)::float allowed, sum(nch_payment_amount)::float paid
    from carrier_claim_lines where performing_physician_npi is not null group by 1 order by 2 desc, 1 limit ${TOP.physician}`);
  const physSvc = await q(`select performing_physician_npi p, hcpcs_code h, count(*)::int n from carrier_claim_lines where performing_physician_npi = any($1) and hcpcs_code = any($2) group by 1, 2`, [phys.map((p) => p.p), hcTop.map((h) => h.c)]);
  const ps = {};
  for (const r of physSvc) (ps[r.p] ||= []).push(r);
  for (const p of phys) {
    node(`npi:${p.p}`, "physician", `Physician NPI ${p.p}`, { npi: p.p, claim_lines: p.n, claims: p.claims, total_allowed_charge: usd(p.allowed), total_medicare_payment: usd(p.paid), note: "A synthetic NPI: DE-SynPUF carries no physician names." });
    edge(`npi:${p.p}`, "table:carrier_claim_lines", "PERFORMS_IN", `carrier_claim_lines.performing_physician_npi = ${p.p} (${num(p.n)} lines)`);
    for (const r of (ps[p.p] || []).sort((a, b) => b.n - a.n).slice(0, 3)) edge(`npi:${p.p}`, `svc:${r.h}`, "PERFORMS", `carrier_claim_lines.performing_physician_npi + hcpcs_code (${num(r.n)} lines)`);
  }
  log(`physicians ${phys.length}`);

  // ------------------------------------------------------------------ individual beneficiaries (the costliest)
  const bens = await q(`select b.id, b.desynpuf_id, b.birth_date, b.death_date, b.sex_code, b.race_code, b.state_code, s.tot::float tot, s.yrs
    from beneficiaries b join (select beneficiary_id, sum(inpatient_medicare_reimbursement + outpatient_medicare_reimbursement + carrier_medicare_reimbursement) tot, count(*)::int yrs from beneficiary_years group by 1) s on s.beneficiary_id = b.id
    order by s.tot desc, b.id limit ${TOP.beneficiary}`);
  const ids = bens.map((b) => b.id);
  const bCond = await q(`select y.beneficiary_id b, bc.chronic_condition_id c, count(*)::int yrs from beneficiary_years y join beneficiary_year_conditions bc on bc.beneficiary_year_id = y.id where y.beneficiary_id = any($1) group by 1, 2`, [ids]);
  const bIp = await q(`select beneficiary_id b, drg_code d, count(*)::int n, sum(claim_payment_amount)::float paid from inpatient_claims where beneficiary_id = any($1) group by 1, 2`, [ids]);
  const bCnt = {};
  for (const [k, tab] of [["ip", "inpatient_claims"], ["op", "outpatient_claims"], ["car", "carrier_claims"], ["rx", "prescription_drug_events"]])
    for (const r of await q(`select beneficiary_id b, count(*)::int n from ${tab} where beneficiary_id = any($1) group by 1`, [ids])) (bCnt[r.b] ||= {})[k] = r.n;
  const bDx = await q(`select b, code, count(*)::int n from (
      select c.beneficiary_id b, d.icd9_code code from inpatient_claim_diagnoses d join inpatient_claims c on c.id = d.inpatient_claim_id where c.beneficiary_id = any($1)
      union all select c.beneficiary_id, d.icd9_code from outpatient_claim_diagnoses d join outpatient_claims c on c.id = d.outpatient_claim_id where c.beneficiary_id = any($1)
      union all select c.beneficiary_id, d.icd9_code from carrier_claim_diagnoses d join carrier_claims c on c.id = d.carrier_claim_id where c.beneficiary_id = any($1)) x
    where code = any($2) group by 1, 2`, [ids, dxCodes]);
  const bRx = await q(`select beneficiary_id b, product_service_id d, count(*)::int n from prescription_drug_events where beneficiary_id = any($1) and product_service_id = any($2) group by 1, 2`, [ids, drugs.map((d) => d.c)]);
  const grp = (rows, key) => { const m = {}; for (const r of rows) (m[r[key]] ||= []).push(r); return m; };
  const gCond = grp(bCond, "b"), gIp = grp(bIp, "b"), gDx = grp(bDx, "b"), gRx = grp(bRx, "b");
  const SEX = { 1: "Male", 2: "Female" }, RACE = { 1: "White", 2: "Black", 3: "Other", 5: "Hispanic" };
  for (const b of bens) {
    const c = bCnt[b.id] || {};
    const conds = (gCond[b.id] || []).map((r) => nodes.get(`condition:${r.c}`)?.label).filter(Boolean);
    node(`ben:${b.id}`, "beneficiary", `Beneficiary ${b.desynpuf_id}`, { beneficiary_id: b.id, desynpuf_id: b.desynpuf_id, birth_date: b.birth_date, death_date: b.death_date, sex: SEX[b.sex_code], race: RACE[b.race_code],
      state: N.STATES[b.state_code], years_enrolled: b.yrs, total_medicare_reimbursement_2008_2010: usd(b.tot), inpatient_stays: c.ip || 0, outpatient_visits: c.op || 0, physician_claims: c.car || 0, prescription_fills: c.rx || 0,
      chronic_conditions: conds.join("; "), synthetic: "yes: a synthetic record, not a real person" });
    edge(`ben:${b.id}`, "table:beneficiaries", "RECORD_IN", `beneficiaries.id = ${b.id}`);
    if (nodes.has(`state:${b.state_code}`)) edge(`ben:${b.id}`, `state:${b.state_code}`, "LIVES_IN", "beneficiaries.state_code");
    for (const r of (gCond[b.id] || []).sort((x, y) => y.yrs - x.yrs || x.c - y.c).slice(0, 5)) edge(`ben:${b.id}`, `condition:${r.c}`, "HAS_CONDITION", `beneficiary_year_conditions.chronic_condition_id via beneficiary_years.beneficiary_id (flagged in ${r.yrs} of ${b.yrs} years; the 5 most persistent shown)`);
    for (const r of (gIp[b.id] || []).filter((r) => nodes.has(`drg:${r.d}`)).sort((x, y) => y.paid - x.paid).slice(0, 2)) edge(`ben:${b.id}`, `drg:${r.d}`, "ADMITTED_UNDER", `inpatient_claims.beneficiary_id + drg_code (${r.n} stays)`);
    for (const r of (gDx[b.id] || []).sort((x, y) => y.n - x.n).slice(0, 3)) edge(`ben:${b.id}`, `dx:${r.code}`, "DIAGNOSED_WITH", `claim diagnoses of this beneficiary's claims (${r.n} rows)`);
    for (const r of (gRx[b.id] || []).sort((x, y) => y.n - x.n).slice(0, 2)) edge(`ben:${b.id}`, `ndc:${r.d}`, "FILLED", `prescription_drug_events.beneficiary_id + product_service_id (${r.n} fills)`);
  }
  log(`beneficiaries ${bens.length}`);

  // ------------------------------------------------------------------ Discover's processes and rules, and our checked rules
  const model = readJson(path.join(DATA, "process", "model.json"), {});
  const labels = readJson(path.join(DATA, "labels.json"), { processes: {} });
  for (const [t, p] of Object.entries(model)) {
    node(`process:${t}`, "process", (labels.processes[t] || {}).name || t, { object_type: t, grain: p.grain, cases: p.num_cases, events: p.num_events, activities: p.num_activities, variants: p.variants_total,
      description: (labels.processes[t] || {}).purpose, source: "Mined by ASCEND Discover (pm4py) from the database's own date columns" });
    for (const s of p.source_tables || []) edge(`process:${t}`, `table:${s}`, "MINED_FROM", `${s} date columns: ${[...new Set(Object.keys(p.start_activities).concat(...p.dfg_edges.map((e) => [e.source, e.target])).filter((a) => a.startsWith(s + ".")).map((a) => a.split(".")[1]))].join(", ")}`);
  }
  const addRule = (id, r, by) => {
    const text = strip(r.text);
    node(`rule:${id}`, "rule", text.length > 96 ? text.slice(0, 95) + "…" : text, { rule_id: id, text, found_by: (r.provenance?.found_by || []).join(", "), by, severity: r.severity, level: r.provenance?.level,
      rows_checked: r.provenance?.rows_checked, violations: r.provenance?.violations, support: r.provenance?.support, form: r.form });
    for (const t of r.scope?.tables || []) edge(`rule:${id}`, `table:${strip(t)}`, "APPLIES_TO", "rule scope");
    for (const c of r.scope?.columns || []) edge(`rule:${id}`, `column:${strip(c)}`, "CONSTRAINS", strip(c));
    const m = /^Each (\S+) /.exec(text);
    if (m && nodes.has(`process:${m[1]}`)) edge(`rule:${id}`, `process:${m[1]}`, "DESCRIBES", "process object type named in the rule");
  };
  for (const r of discoverRules) addRule(r.id, r, "discover");
  for (const r of checked) addRule("c" + r.id, r, "checked");
  log(`rules ${discoverRules.length} Discover + ${checked.length} checked`);

  const g = { nodes: [...nodes.values()], edges };
  writeJson(path.join(DATA, "graph.json"), g);
  const byKind = {}, byType = {};
  for (const n of g.nodes) byKind[n.kind] = (byKind[n.kind] || 0) + 1;
  for (const e of g.edges) byType[e.type] = (byType[e.type] || 0) + 1;
  console.log("graph:", g.nodes.length, "nodes", edges.length, "edges\nkinds", JSON.stringify(byKind), "\nedge types", JSON.stringify(byType));
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
