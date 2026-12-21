"""Load CMS DE-SynPUF CSVs into the local PostgreSQL container (synpuf-postgres, db synpuf).

For each sample N: unzip its ZIPs into csv/sN, COPY the CSVs (text columns) into UNLOGGED staging
tables, transform into the 15 normalized tables (schema.sql), record the sample in stg.load_log,
drop staging, delete csv/sN. One transaction per sample, so a failed sample leaves no partial rows.

    python -I scripts/load_synpuf.py <synPUF dir> [sample ...]
"""
import csv, subprocess, sys, time, zipfile, shutil
from pathlib import Path

ROOT = Path(sys.argv[1]); ZIPS = ROOT / "zips"; CSV = ROOT / "csv"
SAMPLES = [int(a) for a in sys.argv[2:] if a.isdigit()] or list(range(1, 21))
PSQL = ["docker", "exec", "-i", "synpuf-postgres", "psql", "-U", "postgres", "-d", "synpuf", "-v", "ON_ERROR_STOP=1", "-q"]

def psql(sql, tx=True):
    r = subprocess.run(PSQL + (["-1"] if tx else []), input=sql, text=True, capture_output=True)
    if r.returncode: raise SystemExit(f"psql failed:\n{r.stderr[-3000:]}")
    return r.stdout

def header(p):
    with open(p, newline="", encoding="utf-8") as f: return next(csv.reader(f))

def stage(table, path_in_container, cols):
    ddl = ", ".join(f'{c.lower()} text' for c in cols)
    return f"CREATE UNLOGGED TABLE stg.{table} ({ddl});\nCOPY stg.{table} FROM '{path_in_container}' WITH (FORMAT csv, HEADER true);\nANALYZE stg.{table};\n"

CONDITIONS = [("SP_ALZHDMTA", "Alzheimer or related disorders or senile"), ("SP_CHF", "Heart Failure"),
  ("SP_CHRNKIDN", "Chronic Kidney Disease"), ("SP_CNCR", "Cancer"), ("SP_COPD", "Chronic Obstructive Pulmonary Disease"),
  ("SP_DEPRESSN", "Depression"), ("SP_DIABETES", "Diabetes"), ("SP_ISCHMCHT", "Ischemic Heart Disease"),
  ("SP_OSTEOPRS", "Osteoporosis"), ("SP_RA_OA", "Rheumatoid Arthritis and Osteoarthritis"),
  ("SP_STRKETIA", "Stroke/transient Ischemic Attack")]

D = lambda c: f"to_date(nullif({c},''),'YYYYMMDD')"
NUM = lambda c: f"nullif({c},'')::numeric"
TXT = lambda c: f"nullif({c},'')"
SMALL = lambda c: f"nullif({c},'')::smallint"

def unpivot(prefix, n, alias="s"):
    return " UNION ALL ".join(f"SELECT {alias}.claim_id_pk, {i}, {alias}.{prefix}{i}" for i in range(1, n + 1))

def bene_sql(n, years):
    sql = ""
    allb = " UNION ALL ".join(f"SELECT * FROM stg.bene_{y}" for y in years)
    sql += f"""INSERT INTO beneficiaries (desynpuf_id, sample_number, birth_date, death_date, sex_code, race_code, state_code, county_code)
SELECT desynpuf_id, {n}, min({D('bene_birth_dt')}), max({D('bene_death_dt')}), min(bene_sex_ident_cd::smallint),
       min(bene_race_cd::smallint), min(sp_state_code::smallint), min(bene_county_cd::smallint)
FROM ({allb}) u GROUP BY desynpuf_id ORDER BY desynpuf_id;\n"""
    for y in years:
        sql += f"""INSERT INTO beneficiary_years (beneficiary_id, year, esrd, part_a_coverage_months, part_b_coverage_months,
  hmo_coverage_months, part_d_coverage_months, inpatient_medicare_reimbursement, inpatient_beneficiary_responsibility,
  inpatient_primary_payer_amount, outpatient_medicare_reimbursement, outpatient_beneficiary_responsibility,
  outpatient_primary_payer_amount, carrier_medicare_reimbursement, carrier_beneficiary_responsibility, carrier_primary_payer_amount)
SELECT b.id, {y}, s.bene_esrd_ind = 'Y', s.bene_hi_cvrage_tot_mons::smallint, s.bene_smi_cvrage_tot_mons::smallint,
  s.bene_hmo_cvrage_tot_mons::smallint, s.plan_cvrg_mos_num::smallint, s.medreimb_ip::numeric, s.benres_ip::numeric, s.pppymt_ip::numeric,
  s.medreimb_op::numeric, s.benres_op::numeric, s.pppymt_op::numeric, s.medreimb_car::numeric, s.benres_car::numeric, s.pppymt_car::numeric
FROM stg.bene_{y} s JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id ORDER BY b.id;\n"""
        vals = ", ".join(f"('{c}', s.{c.lower()})" for c, _ in CONDITIONS)
        sql += f"""INSERT INTO beneficiary_year_conditions (beneficiary_year_id, chronic_condition_id)
SELECT y.id, cc.id FROM stg.bene_{y} s
JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id
JOIN beneficiary_years y ON y.beneficiary_id = b.id AND y.year = {y}
CROSS JOIN LATERAL (VALUES {vals}) v(col, val)
JOIN chronic_conditions cc ON cc.source_column = v.col WHERE v.val = '1';\n"""
    return sql

def inpatient_sql():
    s = f"""INSERT INTO inpatient_claims (beneficiary_id, claim_id, segment, claim_from_date, claim_thru_date, provider_number,
  claim_payment_amount, primary_payer_paid_amount, attending_physician_npi, operating_physician_npi, other_physician_npi,
  admission_date, admitting_diagnosis_code, pass_thru_per_diem_amount, inpatient_deductible_amount, part_a_coinsurance_liability,
  blood_deductible_liability, utilization_day_count, discharge_date, drg_code)
SELECT b.id, s.clm_id::bigint, s.segment::smallint, {D('s.clm_from_dt')}, {D('s.clm_thru_dt')}, s.prvdr_num, s.clm_pmt_amt::numeric,
  s.nch_prmry_pyr_clm_pd_amt::numeric, {TXT('s.at_physn_npi')}, {TXT('s.op_physn_npi')}, {TXT('s.ot_physn_npi')}, {D('s.clm_admsn_dt')},
  {TXT('s.admtng_icd9_dgns_cd')}, s.clm_pass_thru_per_diem_amt::numeric, {NUM('s.nch_bene_ip_ddctbl_amt')}, s.nch_bene_pta_coinsrnc_lbltly_am::numeric,
  s.nch_bene_blood_ddctbl_lbltly_am::numeric, {SMALL('s.clm_utlztn_day_cnt')}, {D('s.nch_bene_dschrg_dt')}, s.clm_drg_cd
FROM stg.inpatient s JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id ORDER BY s.clm_id::bigint, s.segment::smallint;\n"""
    s = s.replace("nch_bene_pta_coinsrnc_lbltly_am", "nch_bene_pta_coinsrnc_lblty_am").replace("nch_bene_blood_ddctbl_lbltly_am", "nch_bene_blood_ddctbl_lblty_am")
    for tbl, pre, n in (("inpatient_claim_diagnoses", "icd9_dgns_cd_", 10), ("inpatient_claim_procedures", "icd9_prcdr_cd_", 6)):
        u = " UNION ALL ".join(f"SELECT clm_id, segment, {i} AS pos, {pre}{i} AS code FROM stg.inpatient" for i in range(1, n + 1))
        s += f"""INSERT INTO {tbl} (inpatient_claim_id, position, icd9_code)
SELECT c.id, u.pos, u.code FROM ({u}) u JOIN inpatient_claims c ON c.claim_id = u.clm_id::bigint AND c.segment = u.segment::smallint
WHERE nullif(u.code,'') IS NOT NULL;\n"""
    return s

def outpatient_sql():
    s = f"""INSERT INTO outpatient_claims (beneficiary_id, claim_id, segment, claim_from_date, claim_thru_date, provider_number,
  claim_payment_amount, primary_payer_paid_amount, attending_physician_npi, operating_physician_npi, other_physician_npi,
  blood_deductible_liability, part_b_deductible_amount, part_b_coinsurance_amount, admitting_diagnosis_code)
SELECT b.id, s.clm_id::bigint, s.segment::smallint, {D('s.clm_from_dt')}, {D('s.clm_thru_dt')}, s.prvdr_num, s.clm_pmt_amt::numeric,
  s.nch_prmry_pyr_clm_pd_amt::numeric, {TXT('s.at_physn_npi')}, {TXT('s.op_physn_npi')}, {TXT('s.ot_physn_npi')},
  s.nch_bene_blood_ddctbl_lblty_am::numeric, s.nch_bene_ptb_ddctbl_amt::numeric, s.nch_bene_ptb_coinsrnc_amt::numeric, {TXT('s.admtng_icd9_dgns_cd')}
FROM stg.outpatient s JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id ORDER BY s.clm_id::bigint, s.segment::smallint;\n"""
    for tbl, col, pre, n in (("outpatient_claim_diagnoses", "icd9_code", "icd9_dgns_cd_", 10),
                             ("outpatient_claim_procedures", "icd9_code", "icd9_prcdr_cd_", 6),
                             ("outpatient_claim_hcpcs", "hcpcs_code", "hcpcs_cd_", 45)):
        u = " UNION ALL ".join(f"SELECT clm_id, segment, {i} AS pos, {pre}{i} AS code FROM stg.outpatient" for i in range(1, n + 1))
        s += f"""INSERT INTO {tbl} (outpatient_claim_id, position, {col})
SELECT c.id, u.pos, u.code FROM ({u}) u JOIN outpatient_claims c ON c.claim_id = u.clm_id::bigint AND c.segment = u.segment::smallint
WHERE nullif(u.code,'') IS NOT NULL;\n"""
    return s

def carrier_sql():
    s = f"""INSERT INTO carrier_claims (beneficiary_id, claim_id, claim_from_date, claim_thru_date)
SELECT b.id, s.clm_id::bigint, {D('s.clm_from_dt')}, {D('s.clm_thru_dt')}
FROM stg.carrier s JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id ORDER BY s.clm_id::bigint;\n"""
    u = " UNION ALL ".join(f"SELECT clm_id, {i} AS pos, icd9_dgns_cd_{i} AS code FROM stg.carrier" for i in range(1, 9))
    s += f"""INSERT INTO carrier_claim_diagnoses (carrier_claim_id, position, icd9_code)
SELECT c.id, u.pos, u.code FROM ({u}) u JOIN carrier_claims c ON c.claim_id = u.clm_id::bigint WHERE nullif(u.code,'') IS NOT NULL;\n"""
    u = " UNION ALL ".join(f"""SELECT clm_id, {i} AS ln, prf_physn_npi_{i} AS npi, tax_num_{i} AS tax, hcpcs_cd_{i} AS hcpcs,
  line_nch_pmt_amt_{i} AS nch, line_bene_ptb_ddctbl_amt_{i} AS ded, line_bene_prmry_pyr_pd_amt_{i} AS ppp,
  line_coinsrnc_amt_{i} AS coins, line_alowd_chrg_amt_{i} AS alowd, line_prcsg_ind_cd_{i} AS prcsg, line_icd9_dgns_cd_{i} AS dgns FROM stg.carrier""" for i in range(1, 14))
    s += f"""INSERT INTO carrier_claim_lines (carrier_claim_id, line_number, performing_physician_npi, provider_tax_number, hcpcs_code,
  nch_payment_amount, part_b_deductible_amount, primary_payer_paid_amount, coinsurance_amount, allowed_charge_amount,
  processing_indicator_code, line_diagnosis_code)
SELECT c.id, u.ln, {TXT('u.npi')}, {TXT('u.tax')}, {TXT('u.hcpcs')}, coalesce({NUM('u.nch')},0), coalesce({NUM('u.ded')},0),
  coalesce({NUM('u.ppp')},0), coalesce({NUM('u.coins')},0), coalesce({NUM('u.alowd')},0), {TXT('u.prcsg')}, {TXT('u.dgns')}
FROM ({u}) u JOIN carrier_claims c ON c.claim_id = u.clm_id::bigint
WHERE nullif(u.npi,'') IS NOT NULL OR nullif(u.tax,'') IS NOT NULL OR nullif(u.hcpcs,'') IS NOT NULL OR nullif(u.prcsg,'') IS NOT NULL
   OR nullif(u.dgns,'') IS NOT NULL OR coalesce({NUM('u.nch')},0) <> 0 OR coalesce({NUM('u.ded')},0) <> 0 OR coalesce({NUM('u.ppp')},0) <> 0
   OR coalesce({NUM('u.coins')},0) <> 0 OR coalesce({NUM('u.alowd')},0) <> 0;\n"""
    return s

PDE_SQL = f"""INSERT INTO prescription_drug_events (beneficiary_id, pde_id, service_date, product_service_id, quantity_dispensed,
  days_supply, patient_pay_amount, total_rx_cost_amount)
SELECT b.id, s.pde_id::bigint, {D('s.srvc_dt')}, s.prod_srvc_id, s.qty_dspnsd_num::numeric, s.days_suply_num::smallint,
  s.ptnt_pay_amt::numeric, s.tot_rx_cst_amt::numeric
FROM stg.pde s JOIN beneficiaries b ON b.desynpuf_id = s.desynpuf_id ORDER BY s.pde_id::bigint;\n"""

def load_sample(n):
    d = CSV / f"s{n}"; d.mkdir(parents=True, exist_ok=True)
    for z in sorted(ZIPS.glob(f"*Sample_{n}.zip")) + sorted(ZIPS.glob(f"*Sample_{n}[AB].zip")):
        with zipfile.ZipFile(z) as zf: zf.extractall(d)
    c = f"/tmp/s{n}/"   # CSVs are copied into the container: server-side COPY from the Windows bind mount hit ENOMEM
    subprocess.run(["docker", "exec", "synpuf-postgres", "rm", "-rf", c], check=True)
    subprocess.run(["docker", "cp", str(d) + "/.", "synpuf-postgres:" + c], check=True)
    subprocess.run(["docker", "exec", "synpuf-postgres", "chmod", "-R", "a+rX", c], check=True)
    years = [y for y in (2008, 2009, 2010) if (d / f"DE1_0_{y}_Beneficiary_Summary_File_Sample_{n}.csv").exists()]
    carriers = sorted(d.glob(f"DE1_0_2008_to_2010_Carrier_Claims_Sample_{n}[AB].csv"))
    fx = lambda name: d / f"DE1_0_2008_to_2010_{name}_Sample_{n}.csv"
    sql = ""
    for y in years:
        p = d / f"DE1_0_{y}_Beneficiary_Summary_File_Sample_{n}.csv"; sql += stage(f"bene_{y}", c + p.name, header(p))
    sql += bene_sql(n, years)
    sql += stage("inpatient", c + fx("Inpatient_Claims").name, header(fx("Inpatient_Claims"))) + inpatient_sql() + "DROP TABLE stg.inpatient;\n"
    sql += stage("outpatient", c + fx("Outpatient_Claims").name, header(fx("Outpatient_Claims"))) + outpatient_sql() + "DROP TABLE stg.outpatient;\n"
    h = header(carriers[0]); first = True
    for p in carriers:
        sql += (stage("carrier", c + p.name, h) if first else f"COPY stg.carrier FROM '{c + p.name}' WITH (FORMAT csv, HEADER true);\n"); first = False
    sql += carrier_sql() + "DROP TABLE stg.carrier;\n"
    sql += stage("pde", c + fx("Prescription_Drug_Events").name, header(fx("Prescription_Drug_Events"))) + PDE_SQL + "DROP TABLE stg.pde;\n"
    sql += "".join(f"DROP TABLE stg.bene_{y};\n" for y in years)
    sql += f"INSERT INTO stg.load_log (sample_number, years) VALUES ({n}, '{','.join(map(str, years))}');\n"
    sql = "CREATE SCHEMA s%d;\n" % n + sql.replace("stg.load_log", "@LL@").replace("stg.", "s%d." % n).replace("@LL@", "stg.load_log") + "DROP SCHEMA s%d;\n" % n
    t = time.time(); psql(sql); print(f"sample {n} loaded in {time.time()-t:.0f}s (bene years {years})", flush=True)
    shutil.rmtree(d)
    subprocess.run(["docker", "exec", "synpuf-postgres", "rm", "-rf", c], check=True)
    psql("ANALYZE;", tx=False)

def add_year(n, y):
    """Add one beneficiary-summary year for an already loaded sample (e.g. a file that arrived later)."""
    d = CSV / f"s{n}_{y}"; d.mkdir(parents=True, exist_ok=True)
    name = f"DE1_0_{y}_Beneficiary_Summary_File_Sample_{n}"
    with zipfile.ZipFile(ZIPS / f"{name}.zip") as zf: zf.extractall(d)
    sql = stage(f"bene_{y}", f"/data/s{n}_{y}/{name}.csv", header(d / f"{name}.csv"))
    sql += f"""UPDATE beneficiaries b SET death_date = {D('s.bene_death_dt')} FROM stg.bene_{y} s
WHERE b.desynpuf_id = s.desynpuf_id AND b.death_date IS NULL AND nullif(s.bene_death_dt,'') IS NOT NULL;\n"""
    full = bene_sql(n, [y])
    sql += full[full.index("INSERT INTO beneficiary_years"):]   # skip the beneficiaries insert: they already exist
    sql += f"DROP TABLE stg.bene_{y};\nUPDATE stg.load_log SET years = years || ',{y}' WHERE sample_number = {n};\n"
    sql = "CREATE SCHEMA a%d_%d;\n" % (n, y) + sql.replace("stg.load_log", "@LL@").replace("stg.", "a%d_%d." % (n, y)).replace("@LL@", "stg.load_log") + "DROP SCHEMA a%d_%d;\n" % (n, y)
    psql(sql); shutil.rmtree(d); print(f"sample {n}: added bene year {y}", flush=True)

if __name__ == "__main__" and sys.argv[2:3] == ["--add-year"]:
    add_year(int(sys.argv[3]), int(sys.argv[4])); sys.exit(0)

if __name__ == "__main__":
    psql("""CREATE SCHEMA IF NOT EXISTS stg;
CREATE TABLE IF NOT EXISTS stg.load_log (sample_number int PRIMARY KEY, years text, loaded_at timestamptz DEFAULT now());
INSERT INTO chronic_conditions (source_column, name) SELECT * FROM (VALUES """ + ",".join(f"('{c}','{nm}')" for c, nm in CONDITIONS) + """) v
WHERE NOT EXISTS (SELECT 1 FROM chronic_conditions);""")
    done = {int(x) for x in psql("SELECT sample_number FROM stg.load_log;", tx=False).split() if x.isdigit()}
    for n in SAMPLES:
        if n in done: print(f"sample {n} already loaded", flush=True); continue
        need = [f"DE1_0_2008_Beneficiary_Summary_File_Sample_{n}.zip", f"DE1_0_2008_to_2010_Inpatient_Claims_Sample_{n}.zip",
                f"DE1_0_2008_to_2010_Outpatient_Claims_Sample_{n}.zip", f"DE1_0_2008_to_2010_Carrier_Claims_Sample_{n}A.zip",
                f"DE1_0_2008_to_2010_Carrier_Claims_Sample_{n}B.zip", f"DE1_0_2008_to_2010_Prescription_Drug_Events_Sample_{n}.zip"]
        if not all((ZIPS / f).exists() for f in need): print(f"sample {n}: ZIPs not complete yet, skipped", flush=True); continue
        load_sample(n)
