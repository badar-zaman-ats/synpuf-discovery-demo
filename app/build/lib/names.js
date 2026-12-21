// Plain-English names we maintain by hand for coded values. Nothing here is a count: counts always
// come from queries. A code with no entry keeps its code as its label (e.g. "ICD-9 7807").

// SSA state codes used by CMS in SP_STATE_CODE.
const STATES = {
  1: "Alabama", 2: "Alaska", 3: "Arizona", 4: "Arkansas", 5: "California", 6: "Colorado", 7: "Connecticut", 8: "Delaware",
  9: "District of Columbia", 10: "Florida", 11: "Georgia", 12: "Hawaii", 13: "Idaho", 14: "Illinois", 15: "Indiana", 16: "Iowa",
  17: "Kansas", 18: "Kentucky", 19: "Louisiana", 20: "Maine", 21: "Maryland", 22: "Massachusetts", 23: "Michigan", 24: "Minnesota",
  25: "Mississippi", 26: "Missouri", 27: "Montana", 28: "Nebraska", 29: "Nevada", 30: "New Hampshire", 31: "New Jersey", 32: "New Mexico",
  33: "New York", 34: "North Carolina", 35: "North Dakota", 36: "Ohio", 37: "Oklahoma", 38: "Oregon", 39: "Pennsylvania", 40: "Puerto Rico",
  41: "Rhode Island", 42: "South Carolina", 43: "South Dakota", 44: "Tennessee", 45: "Texas", 46: "Utah", 47: "Vermont", 48: "Virgin Islands",
  49: "Virginia", 50: "Washington", 51: "West Virginia", 52: "Wisconsin", 53: "Wyoming", 54: "Other (outside the 50 states)",
};
const POSTAL = {
  1: "AL", 2: "AK", 3: "AZ", 4: "AR", 5: "CA", 6: "CO", 7: "CT", 8: "DE", 9: "DC", 10: "FL", 11: "GA", 12: "HI", 13: "ID", 14: "IL", 15: "IN", 16: "IA",
  17: "KS", 18: "KY", 19: "LA", 20: "ME", 21: "MD", 22: "MA", 23: "MI", 24: "MN", 25: "MS", 26: "MO", 27: "MT", 28: "NE", 29: "NV", 30: "NH", 31: "NJ", 32: "NM",
  33: "NY", 34: "NC", 35: "ND", 36: "OH", 37: "OK", 38: "OR", 39: "PA", 40: "PR", 41: "RI", 42: "SC", 43: "SD", 44: "TN", 45: "TX", 46: "UT", 47: "VT", 48: "VI",
  49: "VA", 50: "WA", 51: "WV", 52: "WI", 53: "WY",
};

// ICD-9-CM diagnosis codes (no dot, as stored). Only codes whose meaning is certain.
const ICD9 = {
  "4019": "Unspecified essential hypertension", "4011": "Benign essential hypertension", "2724": "Other and unspecified hyperlipidemia",
  "25000": "Type 2 diabetes without complication", "2720": "Pure hypercholesterolemia", "42731": "Atrial fibrillation",
  "V5869": "Long-term use of other medications", "2449": "Unspecified acquired hypothyroidism", "78079": "Other malaise and fatigue",
  "2859": "Anemia, unspecified", "4280": "Congestive heart failure, unspecified", "496": "Chronic airway obstruction (COPD)",
  "V5861": "Long-term use of anticoagulants", "41400": "Coronary atherosclerosis, unspecified vessel", "41401": "Coronary atherosclerosis of native artery",
  "2722": "Mixed hyperlipidemia", "7295": "Pain in limb", "53081": "Esophageal reflux", "78650": "Chest pain, unspecified", "7242": "Lumbago",
  "5990": "Urinary tract infection", "78605": "Shortness of breath", "73300": "Osteoporosis, unspecified", "78659": "Other chest pain",
  "72252": "Lumbar disc degeneration", "7802": "Syncope and collapse", "71590": "Osteoarthrosis, unspecified site", "V0481": "Influenza vaccination",
  "78651": "Precordial pain", "311": "Depressive disorder, not elsewhere classified", "4439": "Peripheral vascular disease, unspecified", "7823": "Edema",
  "2809": "Iron deficiency anemia, unspecified", "28521": "Anemia in chronic kidney disease", "5859": "Chronic kidney disease, unspecified",
  "5856": "End stage renal disease", "2721": "Pure hyperglyceridemia", "7231": "Cervicalgia (neck pain)", "486": "Pneumonia, organism unspecified",
  "7392": "Somatic dysfunction, thoracic region", "7244": "Thoracic or lumbosacral neuritis or radiculitis", "42789": "Other specified cardiac dysrhythmias",
  "7862": "Cough", "25002": "Type 2 diabetes, uncontrolled", "1101": "Fungal infection of the nails", "7291": "Myalgia and myositis, unspecified",
  "78900": "Abdominal pain, unspecified site", "185": "Malignant neoplasm of prostate", "5849": "Acute kidney failure, unspecified",
  "78609": "Other respiratory abnormalities", "58881": "Secondary hyperparathyroidism of renal origin", "7812": "Abnormality of gait",
  "30000": "Anxiety state, unspecified", "3051": "Tobacco use disorder", "7245": "Backache, unspecified", "5853": "Chronic kidney disease, stage 3",
  "V4581": "Aortocoronary bypass status", "71946": "Pain in joint, lower leg", "7851": "Palpitations", "7804": "Dizziness and giddiness",
  "7850": "Tachycardia, unspecified", "60000": "Enlarged prostate without urinary obstruction", "4279": "Cardiac dysrhythmia, unspecified",
  "27651": "Dehydration", "7224": "Cervical disc degeneration", "7020": "Actinic keratosis", "56210": "Diverticulosis of colon",
  "7391": "Somatic dysfunction, cervical region", "49390": "Asthma, unspecified", "5939": "Unspecified disorder of kidney and ureter", "2768": "Hypopotassemia",
  "7243": "Sciatica", "4240": "Mitral valve disorders", "412": "Old myocardial infarction", "3320": "Parkinson's disease", "7197": "Difficulty in walking",
  "4149": "Chronic ischemic heart disease, unspecified", "71941": "Pain in joint, shoulder", "36616": "Senile nuclear sclerosis (cataract)",
  "4271": "Paroxysmal ventricular tachycardia", "79029": "Other abnormal glucose", "78701": "Nausea with vomiting", "73390": "Bone and cartilage disorder, unspecified",
  "5119": "Pleural effusion, unspecified", "3310": "Alzheimer's disease", "72402": "Spinal stenosis, lumbar region", "72887": "Muscle weakness (generalized)",
  "42732": "Atrial flutter", "V7644": "Screening for prostate cancer", "7213": "Lumbosacral spondylosis", "56400": "Constipation, unspecified",
  "49121": "Obstructive chronic bronchitis with exacerbation", "7840": "Headache", "2761": "Hyponatremia", "V431": "Lens implant status",
  "42769": "Other premature beats", "4241": "Aortic valve disorders", "V4582": "Angioplasty status", "V1046": "History of prostate cancer",
  "4270": "Paroxysmal supraventricular tachycardia", "4254": "Other primary cardiomyopathies", "78791": "Diarrhea", "71945": "Pain in joint, pelvis and thigh",
  "7140": "Rheumatoid arthritis", "27800": "Obesity, unspecified", "51881": "Acute respiratory failure", "7906": "Other abnormal blood chemistry",
  "2689": "Vitamin D deficiency, unspecified", "78071": "Chronic fatigue syndrome", "4660": "Acute bronchitis", "7241": "Pain in thoracic spine",
  "7394": "Somatic dysfunction, sacral region", "42761": "Atrial premature beats", "V5883": "Therapeutic drug monitoring", "72885": "Muscle spasm",
  "72210": "Lumbar disc displacement", "4148": "Other chronic ischemic heart disease", "V4501": "Cardiac pacemaker in place", "V5811": "Chemotherapy encounter",
  "51889": "Other diseases of lung", "79431": "Abnormal electrocardiogram", "5854": "Chronic kidney disease, stage 4", "4272": "Paroxysmal tachycardia, unspecified",
  "4139": "Other and unspecified angina pectoris", "44020": "Atherosclerosis of the extremities", "42760": "Premature beats, unspecified",
  "4779": "Allergic rhinitis", "25060": "Diabetes with neurological complications", "4293": "Cardiomegaly", "79022": "Impaired glucose tolerance",
  "436": "Acute cerebrovascular disease, ill-defined", "24900": "Secondary diabetes without complication", "40390": "Hypertensive chronic kidney disease",
  "V420": "Kidney transplant status", "78702": "Nausea alone", "78039": "Other convulsions", "78321": "Loss of weight", "7234": "Brachial neuritis or radiculitis",
  "43310": "Carotid artery stenosis", "2767": "Hyperpotassemia", "78720": "Dysphagia, unspecified", "5533": "Diaphragmatic hernia",
};
// ICD-9-CM chapters by the first three characters of a code.
function icd9Chapter(code) {
  const c = String(code);
  if (c[0] === "V") return "Supplementary factors (V codes)";
  if (c[0] === "E") return "External causes of injury (E codes)";
  const n = Number(c.slice(0, 3));
  if (!Number.isFinite(n)) return "Other";
  const ranges = [[1, 139, "Infectious and parasitic diseases"], [140, 239, "Neoplasms"], [240, 279, "Endocrine, nutritional, metabolic, immunity"],
    [280, 289, "Blood diseases"], [290, 319, "Mental disorders"], [320, 389, "Nervous system and sense organs"], [390, 459, "Circulatory system"],
    [460, 519, "Respiratory system"], [520, 579, "Digestive system"], [580, 629, "Genitourinary system"], [630, 679, "Pregnancy and childbirth"],
    [680, 709, "Skin"], [710, 739, "Musculoskeletal and connective tissue"], [740, 759, "Congenital anomalies"], [760, 779, "Perinatal conditions"],
    [780, 799, "Symptoms, signs and ill-defined conditions"], [800, 999, "Injury and poisoning"]];
  const r = ranges.find(([a, b]) => n >= a && n <= b);
  return r ? r[2] : "Other";
}
// ICD-9 with the decimal point put back: 4019 -> 401.9, V5869 -> V58.69, E8889 -> E888.9.
const icd9Dotted = (c) => { c = String(c); const k = c[0] === "E" ? 4 : 3; return c.length > k ? `${c.slice(0, k)}.${c.slice(k)}` : c; };

// HCPCS / CPT codes: plain-language names.
const HCPCS = {
  "99213": "Office visit, established patient (level 3)", "36415": "Blood draw (venipuncture)", "99214": "Office visit, established patient (level 4)",
  "85025": "Complete blood count with differential", "97110": "Therapeutic exercises", "99232": "Subsequent hospital visit (level 2)",
  "80053": "Comprehensive metabolic panel", "85610": "Prothrombin time (clotting test)", "80061": "Lipid panel", "99212": "Office visit, established patient (level 2)",
  "A4657": "Syringe with needle", "Q4081": "Epoetin alfa injection (dialysis anemia)", "90999": "Unlisted dialysis procedure", "71010": "Chest X-ray, single view",
  "84443": "Thyroid stimulating hormone (TSH) test", "80048": "Basic metabolic panel", "71020": "Chest X-ray, two views", "93010": "ECG interpretation and report",
  "99233": "Subsequent hospital visit (level 3)", "97140": "Manual therapy", "83036": "Hemoglobin A1c test", "88305": "Tissue pathology examination",
  "98941": "Chiropractic manipulation (3-4 regions)", "A0425": "Ground ambulance mileage", "99211": "Office visit, established patient (level 1)",
  "97530": "Therapeutic activities", "G0008": "Influenza vaccine administration", "90658": "Influenza vaccine", "99231": "Subsequent hospital visit (level 1)",
  "97112": "Neuromuscular re-education", "81001": "Urinalysis with microscopy (automated)", "99285": "Emergency department visit (level 5)", "93000": "Electrocardiogram, complete",
  "92014": "Eye exam, established patient (comprehensive)", "G0283": "Electrical stimulation, unattended", "99215": "Office visit, established patient (level 5)",
  "99284": "Emergency department visit (level 4)", "99308": "Nursing facility visit, subsequent", "77052": "Screening mammography, computer-aided detection",
  "97116": "Gait training", "93005": "ECG tracing only", "99283": "Emergency department visit (level 3)", "85027": "Complete blood count, automated",
  "11721": "Nail debridement (6 or more)", "87086": "Urine culture", "99223": "Initial hospital care (level 3)", "G0202": "Screening mammography, digital",
  "70450": "CT scan of the head without contrast", "97035": "Ultrasound therapy", "99203": "Office visit, new patient (level 3)", "92012": "Eye exam, established patient (intermediate)",
  "98940": "Chiropractic manipulation (1-2 regions)", "A0428": "Ambulance, basic life support, non-emergency", "81003": "Urinalysis, automated, without microscopy",
  "82550": "Creatine kinase (CK) test", "82565": "Creatinine, blood", "83540": "Iron test", "99309": "Nursing facility visit, subsequent (level 3)",
  "80076": "Hepatic function panel", "96372": "Therapeutic injection", "90806": "Psychotherapy, 45-50 minutes", "84439": "Free thyroxine (T4) test",
  "82306": "Vitamin D test", "84153": "PSA (prostate-specific antigen) test", "20610": "Joint injection (major joint)", "82728": "Ferritin test",
  "J2501": "Paricalcitol injection", "92135": "Ophthalmic imaging", "82947": "Glucose test", "93307": "Echocardiography",
};
// MS-DRG major diagnostic category by code range (FY2008 and later).
const MDC = [[1, 19, "Pre-MDC (transplants, tracheostomy, ECMO)"], [20, 103, "Nervous system"], [113, 125, "Eye"], [129, 159, "Ear, nose, mouth and throat"],
  [163, 208, "Respiratory system"], [215, 316, "Circulatory system"], [326, 395, "Digestive system"], [405, 446, "Liver, biliary tract and pancreas"],
  [453, 566, "Musculoskeletal system and connective tissue"], [570, 607, "Skin, subcutaneous tissue and breast"], [614, 645, "Endocrine, nutritional and metabolic"],
  [652, 700, "Kidney and urinary tract"], [707, 730, "Male reproductive system"], [734, 761, "Female reproductive system"], [765, 782, "Pregnancy and childbirth"],
  [789, 795, "Newborns"], [799, 816, "Blood and immune system"], [820, 849, "Myeloproliferative disorders and neoplasms"], [853, 872, "Infectious and parasitic diseases"],
  [876, 887, "Mental diseases and disorders"], [894, 897, "Alcohol and drug use"], [901, 923, "Injuries, poisonings and toxic effects"], [927, 935, "Burns"],
  [939, 951, "Other contact with health services"], [955, 965, "Multiple significant trauma"], [969, 977, "HIV infection"]];
const drgGroup = (code) => { const n = Number(code); const r = MDC.find(([a, b]) => n >= a && n <= b); return r ? r[2] : "Other"; };

const ndcDashed = (c) => { c = String(c); return c.length === 11 ? `${c.slice(0, 5)}-${c.slice(5, 9)}-${c.slice(9)}` : c; };
const hcpcsLevel = (c) => (/^[0-9]/.test(c) ? "CPT (HCPCS level I)" : "HCPCS level II");

module.exports = { STATES, POSTAL, ICD9, icd9Chapter, icd9Dotted, HCPCS, drgGroup, ndcDashed, hcpcsLevel };
