// Glossary: each ontology class plus the Medicare vocabulary around it, placed on the table and column
// that hold it, with real example values. Curated by hand (no model calls); a field is kept only if
// its column exists, and a relation only if both of its terms exist.
//
//   node build/glossary.js     -> data/glossary.json   (run after build/ontology.js)
const path = require("path");
const { DATA, q, readJson, writeJson, pool } = require("../common");

// Numbers quoted in definitions come from the checked rules (build/rules.js), never typed in.
const RULES = (readJson(path.join(DATA, "rules.json"), { rule_set: { rules: [] } }).rule_set.rules || []);
const viol = (fragment) => { const r = RULES.find((x) => x.text.includes(fragment)); if (!r) throw new Error(`no checked rule: ${fragment} (run build/rules.js first)`); return Number(r.provenance.violations).toLocaleString("en-US"); };

// Class terms: category and a definition in plain words. Fields and relations come from ontology.json.
const CLASS_TERMS = {
  Beneficiary: ["Party", "A person enrolled in Medicare. In DE-SynPUF every beneficiary is synthetic: the record is patterned on real data but describes no real person."],
  BeneficiaryYear: ["Financial", "One calendar year of a beneficiary's enrollment: months of Part A, B, HMO and Part D coverage, and what Medicare reimbursed for inpatient, outpatient and physician care."],
  ChronicCondition: ["Regulatory", "One of the 11 chronic conditions Medicare tracks with a yes/no flag per beneficiary and year, such as diabetes, heart failure or cancer."],
  ConditionFlag: ["Regulatory", "A chronic-condition flag that is Yes for one beneficiary in one year. A flag of No is stored as no row."],
  InpatientStay: ["Event", "A hospital stay billed to Medicare Part A: when the patient was admitted and discharged, the DRG, the hospital and what Medicare paid."],
  OutpatientVisit: ["Event", "A hospital outpatient claim billed to Medicare Part B: the dates of the visit, the hospital, the services and what Medicare paid."],
  PhysicianClaim: ["Event", "A claim from a physician or other supplier (a carrier claim), made of one or more service lines."],
  ServiceLine: ["Financial", "One line of a physician claim: the service billed, who performed it, the allowed charge, the Medicare payment and the patient's share."],
  PrescriptionFill: ["Event", "A Part D prescription drug event: one fill of one drug, with quantity, days of supply, what the patient paid and the total cost."],
  Diagnosis: ["Regulatory", "A diagnosis recorded on a claim, coded in ICD-9-CM (for example 401.9, unspecified high blood pressure)."],
  Procedure: ["Activity", "A procedure recorded on an inpatient or outpatient claim, coded in ICD-9-CM."],
  DRG: ["Regulatory", "Diagnosis Related Group: the group an inpatient stay is paid under. Stays in a DRG are expected to use similar resources."],
  ServiceCode: ["Regulatory", "A HCPCS code (including CPT) naming a service, test or supply billed on a physician line or an outpatient claim."],
  Drug: ["Regulatory", "A drug product, identified by its National Drug Code (NDC), as dispensed on a prescription fill."],
  Provider: ["Party", "A hospital or other facility, identified by its Medicare provider number, that bills inpatient and outpatient claims."],
  Physician: ["Party", "A performing physician or supplier, identified by National Provider Identifier (NPI), on physician claim lines."],
  State: ["Location", "A beneficiary's home state, stored as the SSA state code (for example 5 = California, 10 = Florida, 33 = New York)."],
};

// Vocabulary terms: [class slug, term, category, definition, [[property, column, meaning]...], [[via, other term]...]]
const VOCAB = [
  ["DE_SynPUF", "DE-SynPUF", "Document", "CMS's Data Entrepreneurs' Synthetic Public Use File: Medicare claims made up to look like real ones, so people can practise on them. No real patients. This database holds sample 2, 2008 to 2010.",
    [["sampleNumber", "beneficiaries.sample_number", "Which DE-SynPUF sample the person comes from"]], [["describes", "Beneficiary"]]],
  ["PartA", "Medicare Part A", "Regulatory", "Hospital insurance: pays for inpatient hospital stays, skilled nursing and hospice. Coverage is counted in months per year.",
    [["partACoverageMonths", "beneficiary_years.part_a_coverage_months", "Months of Part A coverage in the year"], ["stayPayment", "inpatient_claims.claim_payment_amount", "What Part A paid for the stay"]], [["pays for", "Inpatient Stay"]]],
  ["PartB", "Medicare Part B", "Regulatory", "Medical insurance: pays for physician services, outpatient care, tests and supplies. Coverage is counted in months per year.",
    [["partBCoverageMonths", "beneficiary_years.part_b_coverage_months", "Months of Part B coverage in the year"], ["claimFromDate", "carrier_claims.claim_from_date", "Start of a Part B physician claim"]], [["pays for", "Physician Claim"], ["pays for", "Outpatient Visit"]]],
  ["PartC", "Medicare Advantage (Part C)", "Regulatory", "Private health plans (HMOs and others) that take over a beneficiary's Part A and B coverage. The file counts the months a beneficiary was in an HMO.",
    [["hmoCoverageMonths", "beneficiary_years.hmo_coverage_months", "Months enrolled in a Medicare Advantage (HMO) plan"]], [["covers", "Beneficiary Year"]]],
  ["PartD", "Medicare Part D", "Regulatory", `Prescription drug coverage. A drug fill should fall in a year with Part D coverage; ${viol("filled in a year when the beneficiary had Part D")} fills in this extract fall in a year with 0 months.`,
    [["partDCoverageMonths", "beneficiary_years.part_d_coverage_months", "Months of Part D coverage in the year"], ["totalRxCost", "prescription_drug_events.total_rx_cost_amount", "Total cost of a fill"]], [["pays for", "Prescription Fill"]]],
  ["CoverageMonths", "Coverage Months", "Financial", "How many months of the year a beneficiary was covered, per Part (A, B, Medicare Advantage HMO, D). Always 0 to 12.",
    [["partA", "beneficiary_years.part_a_coverage_months", "Part A months"], ["partB", "beneficiary_years.part_b_coverage_months", "Part B months"], ["hmo", "beneficiary_years.hmo_coverage_months", "HMO months"], ["partD", "beneficiary_years.part_d_coverage_months", "Part D months"]], [["counted per", "Beneficiary Year"]]],
  ["ESRD", "End-Stage Renal Disease (ESRD)", "Regulatory", "Permanent kidney failure needing dialysis or a transplant. Medicare enrolls people with it at any age; the file flags it per year.",
    [["hasEsrd", "beneficiary_years.esrd", "True if the beneficiary had ESRD in the year"]], [["flagged on", "Beneficiary Year"]]],
  ["ClaimSegment", "Claim Segment", "Event", "A claim can be split into numbered segments; the inpatient and outpatient files hold one row per claim and segment.",
    [["segment", "inpatient_claims.segment", "Segment number of an inpatient claim"], ["segmentOutpatient", "outpatient_claims.segment", "Segment number of an outpatient claim"]], [["splits", "Inpatient Stay"], ["splits", "Outpatient Visit"]]],
  ["Coinsurance", "Coinsurance", "Financial", "The share of an allowed charge the patient pays after the deductible; for Part B usually 20%.",
    [["coinsuranceAmount", "carrier_claim_lines.coinsurance_amount", "Coinsurance on a physician line"], ["partACoinsurance", "inpatient_claims.part_a_coinsurance_liability", "Part A coinsurance on a stay"]], [["applies to", "Service Line"]]],
  ["Deductible", "Deductible", "Financial", "What the patient pays before Medicare starts to pay: a Part A amount per stay and a Part B amount per year.",
    [["partBDeductible", "carrier_claim_lines.part_b_deductible_amount", "Part B deductible on a physician line"], ["inpatientDeductible", "inpatient_claims.inpatient_deductible_amount", "Part A deductible on a stay"]], [["applies to", "Service Line"]]],
  ["PrimaryPayer", "Primary Payer", "Financial", "Another insurer that pays before Medicare (for example an employer plan). What it paid is recorded so Medicare can pay the remainder.",
    [["primaryPayerLine", "carrier_claim_lines.primary_payer_paid_amount", "Primary payer's payment on a line"], ["primaryPayerStay", "inpatient_claims.primary_payer_paid_amount", "Primary payer's payment on a stay"]], [["reduces", "Medicare Payment"]]],
  ["AllowedCharge", "Allowed Charge", "Financial", `The amount Medicare approves for a service. Medicare pays its share of this, not of what the provider billed. In this extract ${viol("Medicare's payment never exceeds the allowed charge")} lines pay more than the allowed charge.`,
    [["allowedCharge", "carrier_claim_lines.allowed_charge_amount", "Allowed charge for a line"]], [["caps", "Medicare Payment"]]],
  ["MedicarePayment", "Medicare Payment", "Financial", "What Medicare paid for a claim or a line, per claim type.",
    [["linePayment", "carrier_claim_lines.nch_payment_amount", "Medicare payment on a physician line"], ["stayPayment", "inpatient_claims.claim_payment_amount", `Medicare payment on a stay (${viol("payment is not $0")} are $0)`], ["visitPayment", "outpatient_claims.claim_payment_amount", "Medicare payment on an outpatient claim"]], [["paid for", "Service Line"], ["paid for", "Inpatient Stay"]]],
  ["MedicareReimbursement", "Annual Medicare Reimbursement", "Financial", "What Medicare reimbursed for a beneficiary in a year, split into inpatient, outpatient and physician (carrier) care.",
    [["inpatient", "beneficiary_years.inpatient_medicare_reimbursement", "Inpatient reimbursement for the year"], ["outpatient", "beneficiary_years.outpatient_medicare_reimbursement", "Outpatient reimbursement for the year"], ["carrier", "beneficiary_years.carrier_medicare_reimbursement", "Physician reimbursement for the year"]], [["totalled in", "Beneficiary Year"]]],
  ["BeneficiaryResponsibility", "Beneficiary Responsibility", "Financial", "What the beneficiary owes for a year's care (deductibles and coinsurance), per claim type.",
    [["inpatient", "beneficiary_years.inpatient_beneficiary_responsibility", "Owed for inpatient care"], ["outpatient", "beneficiary_years.outpatient_beneficiary_responsibility", "Owed for outpatient care"], ["carrier", "beneficiary_years.carrier_beneficiary_responsibility", "Owed for physician care"]], [["owed in", "Beneficiary Year"]]],
  ["UtilizationDay", "Utilization Day", "Activity", `A day of a hospital stay counted against the patient's Part A benefit. It should equal discharge date minus admission date; ${viol("utilization day count")} stays differ.`,
    [["utilizationDays", "inpatient_claims.utilization_day_count", "Utilization days on a stay"], ["admissionDate", "inpatient_claims.admission_date", "Admission date"], ["dischargeDate", "inpatient_claims.discharge_date", "Discharge date"]], [["counted on", "Inpatient Stay"]]],
  ["AdmittingDiagnosis", "Admitting Diagnosis", "Regulatory", "The diagnosis a patient had when admitted, as an ICD-9 code, before the hospital's final diagnoses.",
    [["admittingDiagnosis", "inpatient_claims.admitting_diagnosis_code", "Admitting diagnosis of a stay"], ["admittingDiagnosisOutpatient", "outpatient_claims.admitting_diagnosis_code", "Admitting diagnosis of an outpatient claim"]], [["recorded on", "Inpatient Stay"], ["coded as", "Diagnosis"]]],
  ["AttendingPhysician", "Attending Physician", "Party", "The physician responsible for a patient during a hospital stay, identified by NPI on the inpatient claim.",
    [["attendingNpi", "inpatient_claims.attending_physician_npi", "Attending physician's NPI"]], [["attends", "Inpatient Stay"], ["identified as", "Physician"]]],
  ["PassThrough", "Pass-Through Per Diem", "Financial", "A daily amount Medicare pays on top of the DRG payment for certain costs, such as capital or medical education.",
    [["passThroughPerDiem", "inpatient_claims.pass_thru_per_diem_amount", "Pass-through per diem on a stay"]], [["added to", "Inpatient Stay"]]],
  ["DateOfDeath", "Date of Death", "Event", "The day a beneficiary died. It is recorded only in the year of death, and no claim in this extract starts after it.",
    [["deathDate", "beneficiaries.death_date", "Date of death"], ["birthDate", "beneficiaries.birth_date", "Date of birth"]], [["ends", "Beneficiary"]]],
  ["SSACounty", "SSA County Code", "Location", "A county, coded within its state by the Social Security Administration. It is meaningful only together with the state code.",
    [["countyCode", "beneficiaries.county_code", "SSA county code"], ["stateCode", "beneficiaries.state_code", "SSA state code"]], [["lies in", "State"]]],
];

const sqlEx = async (col) => {
  const [t, c] = col.split(".");
  const [{ nd }] = await q(`select coalesce((select n_distinct from pg_stats where schemaname = 'public' and tablename = $1 and attname = $2), 0)::float nd`, [t, c]);
  if (nd > 0 && nd <= 60) return (await q(`select "${c}"::text v, count(*)::int n from "${t}" where "${c}" is not null group by 1 order by 2 desc, 1 limit 3`)).map((r) => r.v);
  return (await q(`select "${c}"::text v from "${t}" where "${c}" is not null limit 3`)).map((r) => r.v);
};

(async () => {
  const onto = readJson(path.join(DATA, "ontology.json"));
  const cols = new Set((await q(`select table_name || '.' || column_name c from information_schema.columns where table_schema = 'public'`)).map((r) => r.c));
  const label = Object.fromEntries(onto.classes.map((c) => [c.name, c.label]));
  const terms = [];
  const field = async (property, column, meaning) => (cols.has(column) ? { property, column, meaning, examples: await sqlEx(column) } : null);

  for (const c of onto.classes) {
    const [category, definition] = CLASS_TERMS[c.name];
    let fields = [];
    for (const p of onto.properties.filter((p) => p.domain === c.name && p.type === "datatype")) fields.push(await field(p.name, p.column, p.comment));
    if (!fields.length) for (const p of onto.properties.filter((p) => p.range === c.name && p.type === "object").slice(0, 2)) fields.push(await field(p.name, p.column, p.comment));
    const relates = onto.properties.filter((p) => p.type === "object" && p.domain === c.name).map((p) => ({ via: p.label, to: [label[p.range]] }));
    const merged = []; // one entry per relation name, listing every class it reaches
    for (const r of relates) { const m = merged.find((x) => x.via === r.via); if (m) m.to.push(...r.to); else merged.push({ via: r.via, to: [...r.to] }); }
    terms.push({ class: c.name, term: c.label, definition, category, table: c.table, rows: c.rows, documents: null, fields: fields.filter(Boolean), relates: merged, uri: c.uri });
  }
  const known = new Set([...terms.map((t) => t.term), ...VOCAB.map((v) => v[1])]);
  for (const [cls, term, category, definition, fs, rel] of VOCAB) {
    const fields = [];
    for (const [p, c, m] of fs) { const f = await field(p, c, m); if (f) fields.push(f); else console.warn(`  dropped field ${c} of ${term}`); }
    const table = fields[0] ? fields[0].column.split(".")[0] : null;
    const relates = [];
    for (const [via, to] of rel) { if (!known.has(to)) { console.warn(`  dropped relation ${term} ${via} ${to}`); continue; } const m = relates.find((x) => x.via === via); if (m) m.to.push(to); else relates.push({ via, to: [to] }); }
    const rows = table ? Number((await q(`select count(*)::bigint n from "${table}"`))[0].n) : null;
    terms.push({ class: cls, term, definition, category, table, rows, documents: null, fields, relates, uri: onto.classes[0].uri.replace(/#.*/, "#") + cls });
  }
  writeJson(path.join(DATA, "glossary.json"), { built: new Date().toISOString(), terms });
  console.log(`glossary: ${terms.length} terms (${onto.classes.length} classes, ${VOCAB.length} vocabulary), ${terms.reduce((a, t) => a + t.fields.length, 0)} fields placed on real columns, ${terms.reduce((a, t) => a + t.relates.length, 0)} relations`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
