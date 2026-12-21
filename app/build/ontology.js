// Medicare claims ontology: classes, relations and key attributes, each mapped to the table and column
// that hold it, with live counts. Curated by hand (no model calls); counts are queries.
//
//   node build/ontology.js     -> data/ontology.json, data/ontology.ttl
//
// ontology.json keeps the bank format (classes, properties, schema) and adds, per class, `rows`
// (rows of its table), `distinct` (distinct values of its key where the class is a code) and `tables`.
// The Turtle is written from the same JSON, so it always parses.
const fs = require("fs");
const path = require("path");
const { DATA, q, writeJson, pool } = require("../common");

const BASE = "https://ascend.example/medicare/ontology#";
const XSD = ["xsd:string", "xsd:integer", "xsd:decimal", "xsd:date", "xsd:boolean"];
const lit = (s) => JSON.stringify(String(s || ""));

// key: SQL giving the number of distinct values of the class's own identifier, for classes that are codes.
const CLASSES = [
  { name: "Beneficiary", label: "Beneficiary", table: "beneficiaries", comment: "A synthetic Medicare enrollee: birth and death dates, sex, race and home state. Identified by DESYNPUF_ID." },
  { name: "BeneficiaryYear", label: "Beneficiary Year", table: "beneficiary_years", comment: "One calendar year of a beneficiary's enrollment: coverage months by Part, ESRD status, and Medicare reimbursement by claim type." },
  { name: "ChronicCondition", label: "Chronic Condition", table: "chronic_conditions", comment: "One of the 11 chronic conditions Medicare tracks with yes/no flags per year, such as diabetes or heart failure." },
  { name: "ConditionFlag", label: "Condition Flag", table: "beneficiary_year_conditions", comment: "A chronic-condition flag set to Yes for a beneficiary in a year (a flag of No is absence)." },
  { name: "InpatientStay", label: "Inpatient Stay", table: "inpatient_claims", comment: "A hospital stay billed to Medicare Part A: admission and discharge dates, DRG, hospital and payment." },
  { name: "OutpatientVisit", label: "Outpatient Visit", table: "outpatient_claims", comment: "A hospital outpatient claim billed to Medicare Part B: visit dates, hospital and payment." },
  { name: "PhysicianClaim", label: "Physician Claim", table: "carrier_claims", comment: "A carrier claim from a physician or supplier, with one or more service lines." },
  { name: "ServiceLine", label: "Service Line", table: "carrier_claim_lines", comment: "One line of a physician claim: the service (HCPCS), the performing physician, the allowed charge and the Medicare payment." },
  { name: "PrescriptionFill", label: "Prescription Fill", table: "prescription_drug_events", comment: "A Part D prescription drug event: the drug (NDC), quantity, days of supply, patient pay and total cost." },
  { name: "Diagnosis", label: "Diagnosis", table: "carrier_claim_diagnoses", tables: ["inpatient_claim_diagnoses", "outpatient_claim_diagnoses", "carrier_claim_diagnoses"], comment: "An ICD-9 diagnosis code listed on a claim, with its position on the claim.", key: `select count(*)::int n from (select icd9_code from inpatient_claim_diagnoses union select icd9_code from outpatient_claim_diagnoses union select icd9_code from carrier_claim_diagnoses) x` },
  { name: "Procedure", label: "Procedure", table: "inpatient_claim_procedures", tables: ["inpatient_claim_procedures", "outpatient_claim_procedures"], comment: "An ICD-9 procedure code listed on an inpatient or outpatient claim.", key: `select count(*)::int n from (select icd9_code from inpatient_claim_procedures union select icd9_code from outpatient_claim_procedures) x` },
  { name: "DRG", label: "Diagnosis Related Group", table: "inpatient_claims", comment: "The payment group (DRG) an inpatient stay is assigned to; a three-digit code on the inpatient claim.", key: `select count(distinct drg_code)::int n from inpatient_claims` },
  { name: "ServiceCode", label: "Service Code", table: "carrier_claim_lines", tables: ["carrier_claim_lines", "outpatient_claim_hcpcs"], comment: "A HCPCS or CPT code naming a service or supply billed on a physician line or an outpatient claim.", key: `select count(*)::int n from (select hcpcs_code from carrier_claim_lines union select hcpcs_code from outpatient_claim_hcpcs) x where hcpcs_code is not null` },
  { name: "Drug", label: "Drug", table: "prescription_drug_events", comment: "A drug product identified by its National Drug Code (NDC) on a prescription fill.", key: `select count(distinct product_service_id)::int n from prescription_drug_events` },
  { name: "Provider", label: "Hospital Provider", table: "inpatient_claims", tables: ["inpatient_claims", "outpatient_claims"], comment: "A hospital or facility identified by its Medicare provider number, billing inpatient and outpatient claims.", key: `select count(*)::int n from (select provider_number from inpatient_claims union select provider_number from outpatient_claims) x` },
  { name: "Physician", label: "Physician", table: "carrier_claim_lines", comment: "A performing physician or supplier identified by NPI on physician claim lines.", key: `select count(distinct performing_physician_npi)::int n from carrier_claim_lines` },
  { name: "State", label: "State", table: "beneficiaries", comment: "A beneficiary's home state, coded with the SSA state code (5 = California).", key: `select count(distinct state_code)::int n from beneficiaries` },
];

// [name, label, type, domain, range, comment, column]
const PROPS = [
  ["hasYear", "has year", "object", "Beneficiary", "BeneficiaryYear", "A beneficiary has one record per enrolled year.", "beneficiary_years.beneficiary_id"],
  ["hasConditionFlag", "has condition flag", "object", "BeneficiaryYear", "ConditionFlag", "A year carries the chronic-condition flags that were Yes.", "beneficiary_year_conditions.beneficiary_year_id"],
  ["flagsCondition", "flags condition", "object", "ConditionFlag", "ChronicCondition", "A flag names the chronic condition it marks.", "beneficiary_year_conditions.chronic_condition_id"],
  ["hasInpatientStay", "was admitted", "object", "Beneficiary", "InpatientStay", "A beneficiary's hospital stays.", "inpatient_claims.beneficiary_id"],
  ["hasOutpatientVisit", "had outpatient visit", "object", "Beneficiary", "OutpatientVisit", "A beneficiary's hospital outpatient claims.", "outpatient_claims.beneficiary_id"],
  ["hasPhysicianClaim", "had physician claim", "object", "Beneficiary", "PhysicianClaim", "A beneficiary's physician and supplier claims.", "carrier_claims.beneficiary_id"],
  ["hasPrescriptionFill", "filled prescription", "object", "Beneficiary", "PrescriptionFill", "A beneficiary's Part D drug fills.", "prescription_drug_events.beneficiary_id"],
  ["livesIn", "lives in", "object", "Beneficiary", "State", "A beneficiary's home state.", "beneficiaries.state_code"],
  ["hasServiceLine", "has service line", "object", "PhysicianClaim", "ServiceLine", "A physician claim is made of service lines.", "carrier_claim_lines.carrier_claim_id"],
  ["performedBy", "performed by", "object", "ServiceLine", "Physician", "The physician who performed the service on a line.", "carrier_claim_lines.performing_physician_npi"],
  ["billsServiceCode", "bills service", "object", "ServiceLine", "ServiceCode", "The HCPCS code billed on a line.", "carrier_claim_lines.hcpcs_code"],
  ["lineDiagnosis", "for diagnosis", "object", "ServiceLine", "Diagnosis", "The diagnosis a line was billed for.", "carrier_claim_lines.line_diagnosis_code"],
  ["outpatientServiceCode", "bills service", "object", "OutpatientVisit", "ServiceCode", "The HCPCS codes billed on an outpatient claim.", "outpatient_claim_hcpcs.hcpcs_code"],
  ["hasDiagnosis", "lists diagnosis", "object", "InpatientStay", "Diagnosis", "The ICD-9 diagnoses on a stay.", "inpatient_claim_diagnoses.inpatient_claim_id"],
  ["outpatientDiagnosis", "lists diagnosis", "object", "OutpatientVisit", "Diagnosis", "The ICD-9 diagnoses on an outpatient claim.", "outpatient_claim_diagnoses.outpatient_claim_id"],
  ["physicianClaimDiagnosis", "lists diagnosis", "object", "PhysicianClaim", "Diagnosis", "The ICD-9 diagnoses on a physician claim.", "carrier_claim_diagnoses.carrier_claim_id"],
  ["hasProcedure", "lists procedure", "object", "InpatientStay", "Procedure", "The ICD-9 procedures on a stay.", "inpatient_claim_procedures.inpatient_claim_id"],
  ["groupedInto", "grouped into", "object", "InpatientStay", "DRG", "The DRG a stay is paid under.", "inpatient_claims.drg_code"],
  ["billedBy", "billed by", "object", "InpatientStay", "Provider", "The hospital that billed the stay.", "inpatient_claims.provider_number"],
  ["outpatientBilledBy", "billed by", "object", "OutpatientVisit", "Provider", "The hospital that billed the outpatient claim.", "outpatient_claims.provider_number"],
  ["dispensesDrug", "dispenses drug", "object", "PrescriptionFill", "Drug", "The drug (NDC) in a fill.", "prescription_drug_events.product_service_id"],
  // datatype properties
  ["birthDate", "birth date", "datatype", "Beneficiary", "xsd:date", "Date of birth.", "beneficiaries.birth_date"],
  ["deathDate", "death date", "datatype", "Beneficiary", "xsd:date", "Date of death; present only for beneficiaries who died.", "beneficiaries.death_date"],
  ["sexCode", "sex code", "datatype", "Beneficiary", "xsd:integer", "1 = male, 2 = female.", "beneficiaries.sex_code"],
  ["raceCode", "race code", "datatype", "Beneficiary", "xsd:integer", "1 = White, 2 = Black, 3 = Other, 5 = Hispanic.", "beneficiaries.race_code"],
  ["stateCode", "state code", "datatype", "State", "xsd:integer", "SSA state code.", "beneficiaries.state_code"],
  ["coverageYear", "year", "datatype", "BeneficiaryYear", "xsd:integer", "The calendar year of the record.", "beneficiary_years.year"],
  ["partDCoverageMonths", "Part D months", "datatype", "BeneficiaryYear", "xsd:integer", "Months of Part D drug coverage in the year (0 to 12).", "beneficiary_years.part_d_coverage_months"],
  ["hasEsrd", "has ESRD", "datatype", "BeneficiaryYear", "xsd:boolean", "End-stage renal disease indicator.", "beneficiary_years.esrd"],
  ["conditionName", "condition name", "datatype", "ChronicCondition", "xsd:string", "Name of the chronic condition.", "chronic_conditions.name"],
  ["admissionDate", "admission date", "datatype", "InpatientStay", "xsd:date", "Date the patient was admitted.", "inpatient_claims.admission_date"],
  ["dischargeDate", "discharge date", "datatype", "InpatientStay", "xsd:date", "Date the patient was discharged.", "inpatient_claims.discharge_date"],
  ["utilizationDays", "utilization days", "datatype", "InpatientStay", "xsd:integer", "Days of the stay counted by Medicare.", "inpatient_claims.utilization_day_count"],
  ["stayPayment", "Medicare payment", "datatype", "InpatientStay", "xsd:decimal", "Amount Medicare paid for the stay.", "inpatient_claims.claim_payment_amount"],
  ["visitFromDate", "visit start date", "datatype", "OutpatientVisit", "xsd:date", "First day of the outpatient claim.", "outpatient_claims.claim_from_date"],
  ["visitPayment", "Medicare payment", "datatype", "OutpatientVisit", "xsd:decimal", "Amount Medicare paid for the claim.", "outpatient_claims.claim_payment_amount"],
  ["claimFromDate", "claim start date", "datatype", "PhysicianClaim", "xsd:date", "First day of service on the claim.", "carrier_claims.claim_from_date"],
  ["claimThruDate", "claim end date", "datatype", "PhysicianClaim", "xsd:date", "Last day of service on the claim.", "carrier_claims.claim_thru_date"],
  ["allowedCharge", "allowed charge", "datatype", "ServiceLine", "xsd:decimal", "Amount Medicare allows for the line.", "carrier_claim_lines.allowed_charge_amount"],
  ["medicarePayment", "Medicare payment", "datatype", "ServiceLine", "xsd:decimal", "Amount Medicare paid for the line.", "carrier_claim_lines.nch_payment_amount"],
  ["serviceDate", "service date", "datatype", "PrescriptionFill", "xsd:date", "Date the prescription was filled.", "prescription_drug_events.service_date"],
  ["daysSupply", "days supply", "datatype", "PrescriptionFill", "xsd:integer", "Days of medication dispensed.", "prescription_drug_events.days_supply"],
  ["patientPay", "patient pay", "datatype", "PrescriptionFill", "xsd:decimal", "Amount the patient paid.", "prescription_drug_events.patient_pay_amount"],
  ["totalRxCost", "total cost", "datatype", "PrescriptionFill", "xsd:decimal", "Total cost of the fill.", "prescription_drug_events.total_rx_cost_amount"],
  ["icd9Code", "ICD-9 code", "datatype", "Diagnosis", "xsd:string", "The ICD-9 diagnosis code.", "carrier_claim_diagnoses.icd9_code"],
  ["procedureCode", "ICD-9 procedure code", "datatype", "Procedure", "xsd:string", "The ICD-9 procedure code.", "inpatient_claim_procedures.icd9_code"],
  ["drgCode", "DRG code", "datatype", "DRG", "xsd:string", "The three-digit DRG code.", "inpatient_claims.drg_code"],
  ["hcpcsCode", "HCPCS code", "datatype", "ServiceCode", "xsd:string", "The HCPCS or CPT code.", "carrier_claim_lines.hcpcs_code"],
  ["ndcCode", "NDC", "datatype", "Drug", "xsd:string", "The 11-digit National Drug Code.", "prescription_drug_events.product_service_id"],
  ["providerNumber", "provider number", "datatype", "Provider", "xsd:string", "The Medicare provider number.", "inpatient_claims.provider_number"],
  ["npi", "NPI", "datatype", "Physician", "xsd:string", "The National Provider Identifier of the performing physician.", "carrier_claim_lines.performing_physician_npi"],
];

(async () => {
  const tabs = await q(`select c.relname t, c.reltuples::bigint est from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  const rows = {};
  for (const t of tabs) rows[t.t] = (await q(`select count(*)::bigint n from "${t.t}"`))[0].n;
  const cols = new Set((await q(`select table_name || '.' || column_name c from information_schema.columns where table_schema = 'public'`)).map((r) => r.c));
  const classes = [];
  for (const c of CLASSES) {
    if (!(c.table in rows)) throw new Error(`unknown table ${c.table}`);
    const o = { name: c.name, label: c.label, comment: c.comment, table: c.table, uri: BASE + c.name, rows: rows[c.table] };
    if (c.tables) o.tables = c.tables.map((t) => ({ name: t, rows: rows[t] }));
    if (c.key) o.distinct = (await q(c.key))[0].n;
    classes.push(o);
  }
  const names = new Set(classes.map((c) => c.name));
  const props = [];
  for (const [name, label, type, domain, range, comment, column] of PROPS) {
    if (!names.has(domain) || (type === "object" ? !names.has(range) : !XSD.includes(range))) throw new Error(`bad property ${name}`);
    if (!cols.has(column)) throw new Error(`property ${name}: no column ${column}`);
    props.push({ name, label, type, domain, range, comment, column });
  }
  const ttl = [
    `@prefix : <${BASE}> .`, "@prefix owl: <http://www.w3.org/2002/07/owl#> .", "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .", "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .", "",
    `<${BASE.slice(0, -1)}> a owl:Ontology ; rdfs:label "Medicare claims ontology (CMS DE-SynPUF)" ;`,
    `  rdfs:comment "Concepts of a synthetic Medicare claims database (CMS DE-SynPUF, 2008-2010), each mapped to the table that holds it. No real patients." .`, "",
    `:mappedToTable a owl:AnnotationProperty ; rdfs:label "mapped to table" .`, `:mappedToColumn a owl:AnnotationProperty ; rdfs:label "mapped to column" .`, "",
    ...classes.map((c) => `:${c.name} a owl:Class ;\n  rdfs:label ${lit(c.label)} ;\n  rdfs:comment ${lit(c.comment)} ;\n  :mappedToTable ${lit(c.table)} .\n`),
    ...props.map((p) => `:${p.name} a ${p.type === "object" ? "owl:ObjectProperty" : "owl:DatatypeProperty"} ;\n  rdfs:label ${lit(p.label)} ;\n  rdfs:domain :${p.domain} ;\n  rdfs:range ${p.type === "object" ? ":" + p.range : p.range} ;\n  rdfs:comment ${lit(p.comment)} ;\n  :mappedToColumn ${lit(p.column)} .\n`),
  ].join("\n");
  fs.writeFileSync(path.join(DATA, "ontology.ttl"), ttl);
  writeJson(path.join(DATA, "ontology.json"), { classes, properties: props, schema: tabs.map((t) => ({ name: t.t, rows: rows[t.t] })) });
  console.log(`ontology: ${classes.length} classes, ${props.length} properties (${props.filter((p) => p.type === "object").length} relations)`);
  console.log(classes.map((c) => `  ${c.name}: ${c.table} ${c.rows}${c.distinct != null ? " distinct " + c.distinct : ""}`).join("\n"));
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
