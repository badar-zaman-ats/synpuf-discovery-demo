// Rules checked on the live database, in the same record format as Discover's rule set (ir.json).
//
//   node build/rules.js     -> data/rules.json
//
// Each rule is written by us and measured here: `n` rows it applies to, `bad` rows that break it.
// Support is the share that follows it; a rule that holds everywhere is hard, otherwise soft.
// Provenance says "checked", never Discover: these are not mined. The server shows Discover's own
// 109 rules (ir.json) alongside. Nothing is invented: every count below is a query result.
const path = require("path");
const { DATA, q, pool, writeJson } = require("../common");

// level: business (the order and course of events) or column (dependencies and completeness).
const RULES = [
  // ---------------------------------------------------------------- business: order of events
  { level: "business", text: "A patient is discharged on or after the day they were admitted.",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.admission_date", "inpatient_claims.discharge_date"],
    expression: `"admission_date" IS NULL OR "discharge_date" IS NULL OR "admission_date" <= "discharge_date"`,
    sql: `select count(*) filter (where admission_date is not null and discharge_date is not null) n,
      count(*) filter (where discharge_date < admission_date) bad from inpatient_claims` },
  { level: "business", text: "A claim ends on or after the day it starts (inpatient, outpatient and physician claims).",
    tables: ["inpatient_claims", "outpatient_claims", "carrier_claims"],
    columns: ["inpatient_claims.claim_from_date", "inpatient_claims.claim_thru_date", "outpatient_claims.claim_from_date", "outpatient_claims.claim_thru_date", "carrier_claims.claim_from_date", "carrier_claims.claim_thru_date"],
    sql: `select sum(n) n, sum(bad) bad from (
      select count(*) n, count(*) filter (where claim_thru_date < claim_from_date) bad from inpatient_claims
      union all select count(*), count(*) filter (where claim_thru_date < claim_from_date) from outpatient_claims
      union all select count(*), count(*) filter (where claim_thru_date < claim_from_date) from carrier_claims) x` },
  { level: "business", text: "An inpatient claim starts on the day the patient was admitted.",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.claim_from_date", "inpatient_claims.admission_date"],
    expression: `"admission_date" IS NULL OR "claim_from_date" = "admission_date"`,
    sql: `select count(*) filter (where admission_date is not null) n, count(*) filter (where admission_date <> claim_from_date) bad from inpatient_claims` },
  { level: "business", text: "The utilization day count of an inpatient stay equals discharge date minus admission date.",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.utilization_day_count", "inpatient_claims.admission_date", "inpatient_claims.discharge_date"],
    expression: `"utilization_day_count" IS NULL OR "admission_date" IS NULL OR "discharge_date" IS NULL OR "utilization_day_count" = ("discharge_date" - "admission_date")`,
    sql: `select count(*) filter (where utilization_day_count is not null and admission_date is not null and discharge_date is not null) n,
      count(*) filter (where utilization_day_count <> (discharge_date - admission_date)) bad from inpatient_claims` },
  { level: "business", text: "A beneficiary dies after they were born.",
    tables: ["beneficiaries"], columns: ["beneficiaries.birth_date", "beneficiaries.death_date"],
    expression: `"death_date" IS NULL OR "birth_date" IS NULL OR "birth_date" <= "death_date"`,
    sql: `select count(*) filter (where death_date is not null and birth_date is not null) n, count(*) filter (where death_date < birth_date) bad from beneficiaries` },
  { level: "business", text: "No claim or drug fill starts after the beneficiary's date of death.",
    tables: ["beneficiaries", "inpatient_claims", "outpatient_claims", "carrier_claims", "prescription_drug_events"],
    columns: ["beneficiaries.death_date", "inpatient_claims.claim_from_date", "outpatient_claims.claim_from_date", "carrier_claims.claim_from_date", "prescription_drug_events.service_date"],
    sql: `select sum(n) n, sum(bad) bad from (
      select count(*) n, count(*) filter (where c.claim_from_date > b.death_date) bad from inpatient_claims c join beneficiaries b on b.id = c.beneficiary_id where b.death_date is not null
      union all select count(*), count(*) filter (where c.claim_from_date > b.death_date) from outpatient_claims c join beneficiaries b on b.id = c.beneficiary_id where b.death_date is not null
      union all select count(*), count(*) filter (where c.claim_from_date > b.death_date) from carrier_claims c join beneficiaries b on b.id = c.beneficiary_id where b.death_date is not null
      union all select count(*), count(*) filter (where c.service_date > b.death_date) from prescription_drug_events c join beneficiaries b on b.id = c.beneficiary_id where b.death_date is not null) x` },
  { level: "business", text: "Every claim and drug fill belongs to a beneficiary who exists.",
    tables: ["beneficiaries", "inpatient_claims", "outpatient_claims", "carrier_claims", "prescription_drug_events"],
    columns: ["inpatient_claims.beneficiary_id", "outpatient_claims.beneficiary_id", "carrier_claims.beneficiary_id", "prescription_drug_events.beneficiary_id", "beneficiaries.id"],
    implied: true,
    sql: `select sum(n) n, sum(bad) bad from (
      select count(*) n, count(*) filter (where not exists (select 1 from beneficiaries b where b.id = c.beneficiary_id)) bad from inpatient_claims c
      union all select count(*), count(*) filter (where not exists (select 1 from beneficiaries b where b.id = c.beneficiary_id)) from outpatient_claims c
      union all select count(*), count(*) filter (where not exists (select 1 from beneficiaries b where b.id = c.beneficiary_id)) from carrier_claims c
      union all select count(*), count(*) filter (where not exists (select 1 from beneficiaries b where b.id = c.beneficiary_id)) from prescription_drug_events c) x` },
  { level: "business", text: "A prescription is filled in a year when the beneficiary had Part D drug coverage.",
    tables: ["prescription_drug_events", "beneficiary_years"], columns: ["prescription_drug_events.service_date", "prescription_drug_events.beneficiary_id", "beneficiary_years.year", "beneficiary_years.part_d_coverage_months"],
    sql: `select count(*) n, count(*) filter (where coalesce(y.part_d_coverage_months, 0) = 0) bad from prescription_drug_events e
      left join beneficiary_years y on y.beneficiary_id = e.beneficiary_id and y.year = extract(year from e.service_date)` },
  { level: "business", text: "A physician claim falls in a year when the beneficiary had Part B coverage.",
    tables: ["carrier_claims", "beneficiary_years"], columns: ["carrier_claims.claim_from_date", "carrier_claims.beneficiary_id", "beneficiary_years.year", "beneficiary_years.part_b_coverage_months"],
    sql: `select count(*) n, count(*) filter (where coalesce(y.part_b_coverage_months, 0) = 0) bad from carrier_claims e
      left join beneficiary_years y on y.beneficiary_id = e.beneficiary_id and y.year = extract(year from e.claim_from_date)` },
  { level: "business", text: "A hospital stay falls in a year when the beneficiary had Part A coverage.",
    tables: ["inpatient_claims", "beneficiary_years"], columns: ["inpatient_claims.claim_from_date", "inpatient_claims.beneficiary_id", "beneficiary_years.year", "beneficiary_years.part_a_coverage_months"],
    sql: `select count(*) filter (where y.id is not null) n, count(*) filter (where y.part_a_coverage_months = 0) bad from inpatient_claims e
      left join beneficiary_years y on y.beneficiary_id = e.beneficiary_id and y.year = extract(year from e.claim_from_date)` },
  { level: "business", text: "Medicare pays something for every inpatient claim (the payment is not $0).",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.claim_payment_amount"],
    expression: `"claim_payment_amount" IS NULL OR "claim_payment_amount" <> 0`,
    sql: `select count(*) filter (where claim_payment_amount is not null) n, count(*) filter (where claim_payment_amount = 0) bad from inpatient_claims` },
  // ---------------------------------------------------------------- column: dependencies and completeness
  { level: "column", text: "On a physician claim line, Medicare's payment never exceeds the allowed charge.",
    tables: ["carrier_claim_lines"], columns: ["carrier_claim_lines.nch_payment_amount", "carrier_claim_lines.allowed_charge_amount"],
    expression: `"nch_payment_amount" IS NULL OR "allowed_charge_amount" IS NULL OR "nch_payment_amount" <= "allowed_charge_amount"`,
    sql: `select count(*) filter (where nch_payment_amount is not null and allowed_charge_amount is not null) n, count(*) filter (where allowed_charge_amount < nch_payment_amount) bad from carrier_claim_lines` },
  { level: "column", text: "What the patient pays for a prescription never exceeds its total cost.",
    tables: ["prescription_drug_events"], columns: ["prescription_drug_events.patient_pay_amount", "prescription_drug_events.total_rx_cost_amount"],
    expression: `"patient_pay_amount" IS NULL OR "total_rx_cost_amount" IS NULL OR "patient_pay_amount" <= "total_rx_cost_amount"`,
    sql: `select count(*) filter (where patient_pay_amount is not null and total_rx_cost_amount is not null) n, count(*) filter (where patient_pay_amount > total_rx_cost_amount) bad from prescription_drug_events` },
  { level: "column", text: "An inpatient claim payment is never negative.",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.claim_payment_amount"],
    expression: `"claim_payment_amount" IS NULL OR "claim_payment_amount" >= 0`,
    sql: `select count(*) filter (where claim_payment_amount is not null) n, count(*) filter (where claim_payment_amount < 0) bad from inpatient_claims` },
  { level: "column", text: "Each claim appears once: claim id with segment is unique for inpatient and outpatient claims, claim id for physician claims.",
    tables: ["inpatient_claims", "outpatient_claims", "carrier_claims"],
    columns: ["inpatient_claims.claim_id", "inpatient_claims.segment", "outpatient_claims.claim_id", "outpatient_claims.segment", "carrier_claims.claim_id"],
    sql: `select sum(n) n, sum(bad) bad from (
      select count(*) n, count(*) - count(distinct (claim_id, segment)) bad from inpatient_claims
      union all select count(*), count(*) - count(distinct (claim_id, segment)) from outpatient_claims
      union all select count(*), count(*) - count(distinct claim_id) from carrier_claims) x` },
  { level: "column", text: "A diagnosis code is an ICD-9 code: 3 to 5 digits, or V or E codes.",
    tables: ["inpatient_claim_diagnoses", "outpatient_claim_diagnoses", "carrier_claim_diagnoses"],
    columns: ["inpatient_claim_diagnoses.icd9_code", "outpatient_claim_diagnoses.icd9_code", "carrier_claim_diagnoses.icd9_code"],
    sql: `select sum(n) n, sum(bad) bad from (
      select count(*) n, count(*) filter (where icd9_code !~ '^([0-9]{3,5}|V[0-9]{2,4}|E[0-9]{3,4})$') bad from inpatient_claim_diagnoses
      union all select count(*), count(*) filter (where icd9_code !~ '^([0-9]{3,5}|V[0-9]{2,4}|E[0-9]{3,4})$') from outpatient_claim_diagnoses
      union all select count(*), count(*) filter (where icd9_code !~ '^([0-9]{3,5}|V[0-9]{2,4}|E[0-9]{3,4})$') from carrier_claim_diagnoses) x` },
  { level: "column", text: "A DRG code is a three-digit number from 001 to 999.",
    tables: ["inpatient_claims"], columns: ["inpatient_claims.drg_code"],
    expression: `"drg_code" ~ '^[0-9]{3}$' AND "drg_code" <> '000'`,
    sql: `select count(*) n, count(*) filter (where drg_code !~ '^[0-9]{3}$' or drg_code = '000') bad from inpatient_claims` },
  { level: "column", text: "Coverage months (Part A, Part B, Medicare Advantage, Part D) are between 0 and 12.",
    tables: ["beneficiary_years"], columns: ["beneficiary_years.part_a_coverage_months", "beneficiary_years.part_b_coverage_months", "beneficiary_years.hmo_coverage_months", "beneficiary_years.part_d_coverage_months"],
    expression: `"part_a_coverage_months" BETWEEN 0 AND 12 AND "part_b_coverage_months" BETWEEN 0 AND 12 AND "hmo_coverage_months" BETWEEN 0 AND 12 AND "part_d_coverage_months" BETWEEN 0 AND 12`,
    sql: `select count(*) n, count(*) filter (where not (part_a_coverage_months between 0 and 12 and part_b_coverage_months between 0 and 12 and hmo_coverage_months between 0 and 12 and part_d_coverage_months between 0 and 12)) bad from beneficiary_years` },
  { level: "column", text: "A beneficiary has one record per calendar year.",
    tables: ["beneficiary_years"], columns: ["beneficiary_years.beneficiary_id", "beneficiary_years.year"],
    sql: `select count(*) n, count(*) - count(distinct (beneficiary_id, year)) bad from beneficiary_years` },
  { level: "column", text: "Sex code is 1 (male) or 2 (female); race code is 1, 2, 3 or 5.",
    tables: ["beneficiaries"], columns: ["beneficiaries.sex_code", "beneficiaries.race_code"],
    expression: `"sex_code" IN (1, 2) AND "race_code" IN (1, 2, 3, 5)`,
    sql: `select count(*) n, count(*) filter (where sex_code not in (1, 2) or race_code not in (1, 2, 3, 5)) bad from beneficiaries` },
  { level: "column", text: "Every inpatient claim lists at least one diagnosis.",
    tables: ["inpatient_claims", "inpatient_claim_diagnoses"], columns: ["inpatient_claims.id", "inpatient_claim_diagnoses.inpatient_claim_id"],
    sql: `select count(*) n, count(*) filter (where not exists (select 1 from inpatient_claim_diagnoses d where d.inpatient_claim_id = c.id)) bad from inpatient_claims c` },
];

(async () => {
  const out = [];
  for (const [i, r] of RULES.entries()) {
    const [m] = await q(r.sql);
    const n = Number(m.n), bad = Number(m.bad);
    if (!n) { console.log(`  skipped (applies to no rows): ${r.text}`); continue; }
    const support = Math.round((1 - bad / n) * 10000) / 10000;
    out.push({
      id: String(i + 1), text: r.text, expression: r.expression || null,
      scope: { tables: r.tables, columns: r.columns }, tier: null, severity: bad ? "soft" : "hard", solver_skip_reason: null,
      form: r.expression ? "row_predicate" : null,
      provenance: { profiler: "checked", found_by: ["checked"], level: r.level, rows_checked: n, support, confidence: support, violations: bad, implied_by_ddl: !!r.implied, check_sql: r.sql.replace(/\s+/g, " ").trim() },
      classification: null,
    });
    console.log(`${r.level.padEnd(8)} ${String(bad).padStart(8)} of ${String(n).padStart(9)}  ${r.text}`);
  }
  writeJson(path.join(DATA, "rules.json"), { built: new Date().toISOString(), rule_set: { rules: out } });
  console.log(`rules: ${out.length} (${out.filter((r) => r.provenance.level === "business").length} business), ${out.filter((r) => r.provenance.violations).length} with violations`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
