// Plain-English names for the process activities and process types, for display only.
// Written by hand (no model calls): Discover names an activity by the column that timestamps it
// (e.g. inpatient_claims.admission_date); this maps each to the name a hospital or payer executive
// would use. An activity in the model with no name here gets a humanised column name and a warning.
//
//   node build/labels.js     -> data/labels.json   (run after build/processes.js)
const path = require("path");
const { DATA, readJson, writeJson } = require("../common");

const ACTIVITIES = {
  "beneficiaries.death_date": "Beneficiary died",
  "inpatient_claims.claim_from_date": "Hospital claim opened",
  "inpatient_claims.admission_date": "Patient admitted",
  "inpatient_claims.claim_thru_date": "Hospital claim closed",
  "inpatient_claims.discharge_date": "Patient discharged",
  "outpatient_claims.claim_from_date": "Outpatient visit began",
  "outpatient_claims.claim_thru_date": "Outpatient visit ended",
  "carrier_claims.claim_from_date": "Physician visit began",
  "carrier_claims.claim_thru_date": "Physician visit ended",
  "prescription_drug_events.service_date": "Prescription filled",
};
const PROCESSES = {
  beneficiaries: { name: "Beneficiary journey", purpose: "Everything that happens to a Medicare beneficiary in date order: physician visits, outpatient visits, hospital stays, prescription fills and death" },
  inpatient_claims: { name: "Hospital stay", purpose: "One inpatient claim from the claim opening and admission to the claim closing and discharge" },
  admitting_diagnosis: { name: "Care after an admitting diagnosis", purpose: "The outpatient visits and hospital stays that share the same admitting diagnosis code, in date order" },
  provider: { name: "Hospital activity", purpose: "The hospital stays billed by one hospital (provider number), in date order" },
  drg: { name: "Stays by DRG", purpose: "The hospital stays grouped under one diagnosis-related group (DRG), in date order" },
  outpatient_claims: { name: "Outpatient visit", purpose: "One outpatient claim from the start of the visit to its end" },
  carrier_claims: { name: "Physician visit", purpose: "One physician or supplier claim from the start of the service to its end" },
};
// The process types the demo shows (the two one-path claim types stay in the model, not in the list).
const WORKFLOWS = ["beneficiaries", "inpatient_claims", "admitting_diagnosis", "provider", "drg"];

const human = (s) => { const t = s.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
const model = readJson(path.join(DATA, "process", "model.json"), null);
if (!model) { console.error("data/process/model.json is missing: run build/processes.js first"); process.exit(1); }
const types = Object.keys(model);
const acts = [...new Set(types.flatMap((k) => model[k].dfg_edges.flatMap((e) => [e.source, e.target])))].sort();
const out = { activities: {}, processes: {}, workflows: WORKFLOWS.filter((w) => types.includes(w)), default_process: "beneficiaries" };
for (const a of acts) {
  if (!ACTIVITIES[a]) console.warn(`  no curated name for activity ${a}`);
  out.activities[a] = ACTIVITIES[a] || human(a.split(".").pop().replace(/#.*/, ""));
}
for (const t of types) {
  if (!PROCESSES[t]) console.warn(`  no curated name for process ${t}`);
  const p = PROCESSES[t] || { name: human(t), purpose: "" };
  out.processes[t] = { name: p.name, purpose: p.purpose, description: p.purpose };
}
writeJson(path.join(DATA, "labels.json"), out);
console.log(`labels: ${Object.keys(out.activities).length} activities, ${Object.keys(out.processes).length} processes, workflows ${out.workflows.join(", ")}`);
