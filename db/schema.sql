-- DE-SynPUF schema, reproduced from the RDS `synpuf` database (schema only, no data).
-- PostgreSQL 17. Tables are in dependency order.

BEGIN;

CREATE TABLE public."beneficiaries" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "desynpuf_id" character(16) NOT NULL,
    "sample_number" smallint NOT NULL,
    "birth_date" date NOT NULL,
    "death_date" date,
    "sex_code" smallint NOT NULL,
    "race_code" smallint NOT NULL,
    "state_code" smallint NOT NULL,
    "county_code" smallint NOT NULL,
    CONSTRAINT "beneficiaries_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_beneficiaries_desynpuf_id" UNIQUE (desynpuf_id),
    CONSTRAINT "ck_beneficiaries_county" CHECK (((county_code >= 0) AND (county_code <= 999))),
    CONSTRAINT "ck_beneficiaries_death_after_birth" CHECK (((death_date IS NULL) OR (death_date >= birth_date))),
    CONSTRAINT "ck_beneficiaries_desynpuf_id" CHECK ((desynpuf_id ~ '^[0-9A-F]{16}$'::text)),
    CONSTRAINT "ck_beneficiaries_race" CHECK ((race_code = ANY (ARRAY[1, 2, 3, 5]))),
    CONSTRAINT "ck_beneficiaries_sample" CHECK (((sample_number >= 1) AND (sample_number <= 20))),
    CONSTRAINT "ck_beneficiaries_sex" CHECK ((sex_code = ANY (ARRAY[1, 2]))),
    CONSTRAINT "ck_beneficiaries_state" CHECK (((state_code >= 1) AND (state_code <= 54)))
);
COMMENT ON TABLE public."beneficiaries" IS 'Person-level attributes from DE1_0_2008/2009/2010_Beneficiary_Summary_File (identical across years)';
COMMENT ON COLUMN public."beneficiaries"."desynpuf_id" IS 'DESYNPUF_ID';
COMMENT ON COLUMN public."beneficiaries"."sample_number" IS 'DE-SynPUF sample number (taken from the file name)';
COMMENT ON COLUMN public."beneficiaries"."birth_date" IS 'BENE_BIRTH_DT (YYYYMMDD)';
COMMENT ON COLUMN public."beneficiaries"."death_date" IS 'BENE_DEATH_DT (YYYYMMDD); appears only in the year of death';
COMMENT ON COLUMN public."beneficiaries"."sex_code" IS 'BENE_SEX_IDENT_CD: 1=Male, 2=Female';
COMMENT ON COLUMN public."beneficiaries"."race_code" IS 'BENE_RACE_CD: 1=White, 2=Black, 3=Others, 5=Hispanic';
COMMENT ON COLUMN public."beneficiaries"."state_code" IS 'SP_STATE_CODE (SSA state code)';
COMMENT ON COLUMN public."beneficiaries"."county_code" IS 'BENE_COUNTY_CD (SSA county code within state)';

CREATE TABLE public."beneficiary_years" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "beneficiary_id" bigint NOT NULL,
    "year" smallint NOT NULL,
    "esrd" boolean NOT NULL,
    "part_a_coverage_months" smallint NOT NULL,
    "part_b_coverage_months" smallint NOT NULL,
    "hmo_coverage_months" smallint NOT NULL,
    "part_d_coverage_months" smallint NOT NULL,
    "inpatient_medicare_reimbursement" numeric(10,2) NOT NULL,
    "inpatient_beneficiary_responsibility" numeric(10,2) NOT NULL,
    "inpatient_primary_payer_amount" numeric(10,2) NOT NULL,
    "outpatient_medicare_reimbursement" numeric(10,2) NOT NULL,
    "outpatient_beneficiary_responsibility" numeric(10,2) NOT NULL,
    "outpatient_primary_payer_amount" numeric(10,2) NOT NULL,
    "carrier_medicare_reimbursement" numeric(10,2) NOT NULL,
    "carrier_beneficiary_responsibility" numeric(10,2) NOT NULL,
    "carrier_primary_payer_amount" numeric(10,2) NOT NULL,
    CONSTRAINT "beneficiary_years_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_beneficiary_years_bene_year" UNIQUE (beneficiary_id, year),
    CONSTRAINT "ck_beneficiary_years_months" CHECK ((((part_a_coverage_months >= 0) AND (part_a_coverage_months <= 12)) AND ((part_b_coverage_months >= 0) AND (part_b_coverage_months <= 12)) AND ((hmo_coverage_months >= 0) AND (hmo_coverage_months <= 12)) AND ((part_d_coverage_months >= 0) AND (part_d_coverage_months <= 12)))),
    CONSTRAINT "ck_beneficiary_years_nonneg" CHECK (((inpatient_beneficiary_responsibility >= (0)::numeric) AND (inpatient_primary_payer_amount >= (0)::numeric) AND (outpatient_beneficiary_responsibility >= (0)::numeric) AND (outpatient_primary_payer_amount >= (0)::numeric) AND (carrier_medicare_reimbursement >= (0)::numeric) AND (carrier_beneficiary_responsibility >= (0)::numeric) AND (carrier_primary_payer_amount >= (0)::numeric))),
    CONSTRAINT "ck_beneficiary_years_year" CHECK (((year >= 2008) AND (year <= 2010))),
    CONSTRAINT "fk_beneficiary_years_beneficiary" FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."beneficiary_years" IS 'Year-varying attributes from DE1_0_<year>_Beneficiary_Summary_File';
COMMENT ON COLUMN public."beneficiary_years"."year" IS 'Year of the source summary file';
COMMENT ON COLUMN public."beneficiary_years"."esrd" IS 'BENE_ESRD_IND: Y -> true, 0 -> false';
COMMENT ON COLUMN public."beneficiary_years"."part_a_coverage_months" IS 'BENE_HI_CVRAGE_TOT_MONS';
COMMENT ON COLUMN public."beneficiary_years"."part_b_coverage_months" IS 'BENE_SMI_CVRAGE_TOT_MONS';
COMMENT ON COLUMN public."beneficiary_years"."hmo_coverage_months" IS 'BENE_HMO_CVRAGE_TOT_MONS';
COMMENT ON COLUMN public."beneficiary_years"."part_d_coverage_months" IS 'PLAN_CVRG_MOS_NUM';
COMMENT ON COLUMN public."beneficiary_years"."inpatient_medicare_reimbursement" IS 'MEDREIMB_IP';
COMMENT ON COLUMN public."beneficiary_years"."inpatient_beneficiary_responsibility" IS 'BENRES_IP';
COMMENT ON COLUMN public."beneficiary_years"."inpatient_primary_payer_amount" IS 'PPPYMT_IP';
COMMENT ON COLUMN public."beneficiary_years"."outpatient_medicare_reimbursement" IS 'MEDREIMB_OP';
COMMENT ON COLUMN public."beneficiary_years"."outpatient_beneficiary_responsibility" IS 'BENRES_OP';
COMMENT ON COLUMN public."beneficiary_years"."outpatient_primary_payer_amount" IS 'PPPYMT_OP';
COMMENT ON COLUMN public."beneficiary_years"."carrier_medicare_reimbursement" IS 'MEDREIMB_CAR';
COMMENT ON COLUMN public."beneficiary_years"."carrier_beneficiary_responsibility" IS 'BENRES_CAR';
COMMENT ON COLUMN public."beneficiary_years"."carrier_primary_payer_amount" IS 'PPPYMT_CAR';

CREATE TABLE public."carrier_claims" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "beneficiary_id" bigint NOT NULL,
    "claim_id" bigint NOT NULL,
    "claim_from_date" date NOT NULL,
    "claim_thru_date" date NOT NULL,
    CONSTRAINT "carrier_claims_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_carrier_claims_claim_id" UNIQUE (claim_id),
    CONSTRAINT "ck_carrier_claims_dates" CHECK ((claim_thru_date >= claim_from_date)),
    CONSTRAINT "fk_carrier_claims_beneficiary" FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);
CREATE INDEX ix_carrier_claims_beneficiary ON public.carrier_claims USING btree (beneficiary_id);
COMMENT ON TABLE public."carrier_claims" IS 'DE1_0_2008_to_2010_Carrier_Claims files A and B (one row per CLM_ID)';

CREATE TABLE public."carrier_claim_diagnoses" (
    "carrier_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "icd9_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_carrier_claim_diagnoses" PRIMARY KEY (carrier_claim_id, "position"),
    CONSTRAINT "ck_carrier_claim_diagnoses_pos" CHECK ((("position" >= 1) AND ("position" <= 8))),
    CONSTRAINT "fk_carrier_claim_diagnoses_claim" FOREIGN KEY (carrier_claim_id) REFERENCES carrier_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."carrier_claim_diagnoses" IS 'Unpivoted ICD9_DGNS_CD_1..8 of the carrier files';

CREATE TABLE public."carrier_claim_lines" (
    "carrier_claim_id" bigint NOT NULL,
    "line_number" smallint NOT NULL,
    "performing_physician_npi" character varying(10),
    "provider_tax_number" character varying(10),
    "hcpcs_code" character varying(5),
    "nch_payment_amount" numeric(10,2) NOT NULL,
    "part_b_deductible_amount" numeric(10,2) NOT NULL,
    "primary_payer_paid_amount" numeric(10,2) NOT NULL,
    "coinsurance_amount" numeric(10,2) NOT NULL,
    "allowed_charge_amount" numeric(10,2) NOT NULL,
    "processing_indicator_code" character varying(2),
    "line_diagnosis_code" character varying(5),
    CONSTRAINT "pk_carrier_claim_lines" PRIMARY KEY (carrier_claim_id, line_number),
    CONSTRAINT "ck_carrier_claim_lines_number" CHECK (((line_number >= 1) AND (line_number <= 13))),
    CONSTRAINT "fk_carrier_claim_lines_claim" FOREIGN KEY (carrier_claim_id) REFERENCES carrier_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."carrier_claim_lines" IS 'Unpivoted line groups _1.._13 of the carrier files; a line is stored when any line field is non-empty or any line amount is non-zero';
COMMENT ON COLUMN public."carrier_claim_lines"."performing_physician_npi" IS 'PRF_PHYSN_NPI_n';
COMMENT ON COLUMN public."carrier_claim_lines"."provider_tax_number" IS 'TAX_NUM_n';
COMMENT ON COLUMN public."carrier_claim_lines"."hcpcs_code" IS 'HCPCS_CD_n';
COMMENT ON COLUMN public."carrier_claim_lines"."nch_payment_amount" IS 'LINE_NCH_PMT_AMT_n';
COMMENT ON COLUMN public."carrier_claim_lines"."part_b_deductible_amount" IS 'LINE_BENE_PTB_DDCTBL_AMT_n';
COMMENT ON COLUMN public."carrier_claim_lines"."primary_payer_paid_amount" IS 'LINE_BENE_PRMRY_PYR_PD_AMT_n';
COMMENT ON COLUMN public."carrier_claim_lines"."coinsurance_amount" IS 'LINE_COINSRNC_AMT_n';
COMMENT ON COLUMN public."carrier_claim_lines"."allowed_charge_amount" IS 'LINE_ALOWD_CHRG_AMT_n';
COMMENT ON COLUMN public."carrier_claim_lines"."processing_indicator_code" IS 'LINE_PRCSG_IND_CD_n';
COMMENT ON COLUMN public."carrier_claim_lines"."line_diagnosis_code" IS 'LINE_ICD9_DGNS_CD_n';

CREATE TABLE public."chronic_conditions" (
    "id" smallint GENERATED ALWAYS AS IDENTITY,
    "source_column" character varying(12) NOT NULL,
    "name" character varying(80) NOT NULL,
    CONSTRAINT "chronic_conditions_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_chronic_conditions_source_column" UNIQUE (source_column)
);
COMMENT ON TABLE public."chronic_conditions" IS 'The 11 SP_* chronic-condition flag columns of DE1_0_20xx_Beneficiary_Summary_File; names from the CMS DE 1.0 codebook';

CREATE TABLE public."beneficiary_year_conditions" (
    "beneficiary_year_id" bigint NOT NULL,
    "chronic_condition_id" smallint NOT NULL,
    CONSTRAINT "pk_beneficiary_year_conditions" PRIMARY KEY (beneficiary_year_id, chronic_condition_id),
    CONSTRAINT "fk_bene_year_conditions_bene_year" FOREIGN KEY (beneficiary_year_id) REFERENCES beneficiary_years(id) ON DELETE CASCADE,
    CONSTRAINT "fk_bene_year_conditions_condition" FOREIGN KEY (chronic_condition_id) REFERENCES chronic_conditions(id) ON DELETE RESTRICT
);
CREATE INDEX ix_bene_year_conditions_condition ON public.beneficiary_year_conditions USING btree (chronic_condition_id);
COMMENT ON TABLE public."beneficiary_year_conditions" IS 'Unpivoted SP_* flags: one row per flag = 1 (Yes); flag = 2 (No) is represented by absence';

CREATE TABLE public."inpatient_claims" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "beneficiary_id" bigint NOT NULL,
    "claim_id" bigint NOT NULL,
    "segment" smallint NOT NULL,
    "claim_from_date" date,
    "claim_thru_date" date,
    "provider_number" character varying(6) NOT NULL,
    "claim_payment_amount" numeric(10,2) NOT NULL,
    "primary_payer_paid_amount" numeric(10,2) NOT NULL,
    "attending_physician_npi" character varying(10),
    "operating_physician_npi" character varying(10),
    "other_physician_npi" character varying(10),
    "admission_date" date NOT NULL,
    "admitting_diagnosis_code" character varying(5),
    "pass_thru_per_diem_amount" numeric(10,2) NOT NULL,
    "inpatient_deductible_amount" numeric(10,2),
    "part_a_coinsurance_liability" numeric(10,2) NOT NULL,
    "blood_deductible_liability" numeric(10,2) NOT NULL,
    "utilization_day_count" smallint,
    "discharge_date" date NOT NULL,
    "drg_code" character varying(3) NOT NULL,
    CONSTRAINT "inpatient_claims_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_inpatient_claims_claim_segment" UNIQUE (claim_id, segment),
    CONSTRAINT "ck_inpatient_claims_dates" CHECK ((claim_thru_date >= claim_from_date)),
    CONSTRAINT "ck_inpatient_claims_days" CHECK ((utilization_day_count >= 0)),
    CONSTRAINT "ck_inpatient_claims_segment" CHECK ((segment = ANY (ARRAY[1, 2]))),
    CONSTRAINT "ck_inpatient_claims_stay" CHECK ((discharge_date >= admission_date)),
    CONSTRAINT "fk_inpatient_claims_beneficiary" FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);
CREATE INDEX ix_inpatient_claims_beneficiary ON public.inpatient_claims USING btree (beneficiary_id);
COMMENT ON TABLE public."inpatient_claims" IS 'DE1_0_2008_to_2010_Inpatient_Claims; one row per (CLM_ID, SEGMENT)';
COMMENT ON COLUMN public."inpatient_claims"."claim_id" IS 'CLM_ID';
COMMENT ON COLUMN public."inpatient_claims"."segment" IS 'SEGMENT';
COMMENT ON COLUMN public."inpatient_claims"."claim_from_date" IS 'CLM_FROM_DT';
COMMENT ON COLUMN public."inpatient_claims"."claim_thru_date" IS 'CLM_THRU_DT';
COMMENT ON COLUMN public."inpatient_claims"."provider_number" IS 'PRVDR_NUM';
COMMENT ON COLUMN public."inpatient_claims"."claim_payment_amount" IS 'CLM_PMT_AMT';
COMMENT ON COLUMN public."inpatient_claims"."primary_payer_paid_amount" IS 'NCH_PRMRY_PYR_CLM_PD_AMT';
COMMENT ON COLUMN public."inpatient_claims"."attending_physician_npi" IS 'AT_PHYSN_NPI';
COMMENT ON COLUMN public."inpatient_claims"."operating_physician_npi" IS 'OP_PHYSN_NPI';
COMMENT ON COLUMN public."inpatient_claims"."other_physician_npi" IS 'OT_PHYSN_NPI';
COMMENT ON COLUMN public."inpatient_claims"."admission_date" IS 'CLM_ADMSN_DT';
COMMENT ON COLUMN public."inpatient_claims"."admitting_diagnosis_code" IS 'ADMTNG_ICD9_DGNS_CD';
COMMENT ON COLUMN public."inpatient_claims"."pass_thru_per_diem_amount" IS 'CLM_PASS_THRU_PER_DIEM_AMT';
COMMENT ON COLUMN public."inpatient_claims"."inpatient_deductible_amount" IS 'NCH_BENE_IP_DDCTBL_AMT';
COMMENT ON COLUMN public."inpatient_claims"."part_a_coinsurance_liability" IS 'NCH_BENE_PTA_COINSRNC_LBLTY_AM';
COMMENT ON COLUMN public."inpatient_claims"."blood_deductible_liability" IS 'NCH_BENE_BLOOD_DDCTBL_LBLTY_AM';
COMMENT ON COLUMN public."inpatient_claims"."utilization_day_count" IS 'CLM_UTLZTN_DAY_CNT';
COMMENT ON COLUMN public."inpatient_claims"."discharge_date" IS 'NCH_BENE_DSCHRG_DT';
COMMENT ON COLUMN public."inpatient_claims"."drg_code" IS 'CLM_DRG_CD';

CREATE TABLE public."inpatient_claim_diagnoses" (
    "inpatient_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "icd9_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_inpatient_claim_diagnoses" PRIMARY KEY (inpatient_claim_id, "position"),
    CONSTRAINT "ck_inpatient_claim_diagnoses_pos" CHECK ((("position" >= 1) AND ("position" <= 10))),
    CONSTRAINT "fk_inpatient_claim_diagnoses_claim" FOREIGN KEY (inpatient_claim_id) REFERENCES inpatient_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."inpatient_claim_diagnoses" IS 'Unpivoted ICD9_DGNS_CD_1..10 of the inpatient file; position = original suffix';

CREATE TABLE public."inpatient_claim_procedures" (
    "inpatient_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "icd9_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_inpatient_claim_procedures" PRIMARY KEY (inpatient_claim_id, "position"),
    CONSTRAINT "ck_inpatient_claim_procedures_pos" CHECK ((("position" >= 1) AND ("position" <= 6))),
    CONSTRAINT "fk_inpatient_claim_procedures_claim" FOREIGN KEY (inpatient_claim_id) REFERENCES inpatient_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."inpatient_claim_procedures" IS 'Unpivoted ICD9_PRCDR_CD_1..6 of the inpatient file; position = original suffix';

CREATE TABLE public."outpatient_claims" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "beneficiary_id" bigint NOT NULL,
    "claim_id" bigint NOT NULL,
    "segment" smallint NOT NULL,
    "claim_from_date" date,
    "claim_thru_date" date,
    "provider_number" character varying(6) NOT NULL,
    "claim_payment_amount" numeric(10,2) NOT NULL,
    "primary_payer_paid_amount" numeric(10,2) NOT NULL,
    "attending_physician_npi" character varying(10),
    "operating_physician_npi" character varying(10),
    "other_physician_npi" character varying(10),
    "blood_deductible_liability" numeric(10,2) NOT NULL,
    "part_b_deductible_amount" numeric(10,2) NOT NULL,
    "part_b_coinsurance_amount" numeric(10,2) NOT NULL,
    "admitting_diagnosis_code" character varying(5),
    CONSTRAINT "outpatient_claims_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_outpatient_claims_claim_segment" UNIQUE (claim_id, segment),
    CONSTRAINT "ck_outpatient_claims_dates" CHECK ((claim_thru_date >= claim_from_date)),
    CONSTRAINT "ck_outpatient_claims_segment" CHECK ((segment = ANY (ARRAY[1, 2]))),
    CONSTRAINT "fk_outpatient_claims_beneficiary" FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);
CREATE INDEX ix_outpatient_claims_beneficiary ON public.outpatient_claims USING btree (beneficiary_id);
COMMENT ON TABLE public."outpatient_claims" IS 'DE1_0_2008_to_2010_Outpatient_Claims; one row per (CLM_ID, SEGMENT)';
COMMENT ON COLUMN public."outpatient_claims"."claim_id" IS 'CLM_ID';
COMMENT ON COLUMN public."outpatient_claims"."segment" IS 'SEGMENT';
COMMENT ON COLUMN public."outpatient_claims"."provider_number" IS 'PRVDR_NUM';
COMMENT ON COLUMN public."outpatient_claims"."claim_payment_amount" IS 'CLM_PMT_AMT';
COMMENT ON COLUMN public."outpatient_claims"."primary_payer_paid_amount" IS 'NCH_PRMRY_PYR_CLM_PD_AMT';
COMMENT ON COLUMN public."outpatient_claims"."blood_deductible_liability" IS 'NCH_BENE_BLOOD_DDCTBL_LBLTY_AM';
COMMENT ON COLUMN public."outpatient_claims"."part_b_deductible_amount" IS 'NCH_BENE_PTB_DDCTBL_AMT';
COMMENT ON COLUMN public."outpatient_claims"."part_b_coinsurance_amount" IS 'NCH_BENE_PTB_COINSRNC_AMT';
COMMENT ON COLUMN public."outpatient_claims"."admitting_diagnosis_code" IS 'ADMTNG_ICD9_DGNS_CD';

CREATE TABLE public."outpatient_claim_diagnoses" (
    "outpatient_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "icd9_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_outpatient_claim_diagnoses" PRIMARY KEY (outpatient_claim_id, "position"),
    CONSTRAINT "ck_outpatient_claim_diagnoses_pos" CHECK ((("position" >= 1) AND ("position" <= 10))),
    CONSTRAINT "fk_outpatient_claim_diagnoses_claim" FOREIGN KEY (outpatient_claim_id) REFERENCES outpatient_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."outpatient_claim_diagnoses" IS 'Unpivoted ICD9_DGNS_CD_1..10 of the outpatient file';

CREATE TABLE public."outpatient_claim_hcpcs" (
    "outpatient_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "hcpcs_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_outpatient_claim_hcpcs" PRIMARY KEY (outpatient_claim_id, "position"),
    CONSTRAINT "ck_outpatient_claim_hcpcs_pos" CHECK ((("position" >= 1) AND ("position" <= 45))),
    CONSTRAINT "fk_outpatient_claim_hcpcs_claim" FOREIGN KEY (outpatient_claim_id) REFERENCES outpatient_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."outpatient_claim_hcpcs" IS 'Unpivoted HCPCS_CD_1..45 of the outpatient file';

CREATE TABLE public."outpatient_claim_procedures" (
    "outpatient_claim_id" bigint NOT NULL,
    "position" smallint NOT NULL,
    "icd9_code" character varying(5) NOT NULL,
    CONSTRAINT "pk_outpatient_claim_procedures" PRIMARY KEY (outpatient_claim_id, "position"),
    CONSTRAINT "ck_outpatient_claim_procedures_pos" CHECK ((("position" >= 1) AND ("position" <= 6))),
    CONSTRAINT "fk_outpatient_claim_procedures_claim" FOREIGN KEY (outpatient_claim_id) REFERENCES outpatient_claims(id) ON DELETE CASCADE
);
COMMENT ON TABLE public."outpatient_claim_procedures" IS 'Unpivoted ICD9_PRCDR_CD_1..6 of the outpatient file';

CREATE TABLE public."prescription_drug_events" (
    "id" bigint GENERATED ALWAYS AS IDENTITY,
    "beneficiary_id" bigint NOT NULL,
    "pde_id" bigint NOT NULL,
    "service_date" date NOT NULL,
    "product_service_id" character varying(11) NOT NULL,
    "quantity_dispensed" numeric(9,3) NOT NULL,
    "days_supply" smallint NOT NULL,
    "patient_pay_amount" numeric(10,2) NOT NULL,
    "total_rx_cost_amount" numeric(10,2) NOT NULL,
    CONSTRAINT "prescription_drug_events_pkey" PRIMARY KEY (id),
    CONSTRAINT "uq_prescription_drug_events_pde_id" UNIQUE (pde_id),
    CONSTRAINT "ck_pde_nonneg" CHECK (((quantity_dispensed >= (0)::numeric) AND (days_supply >= 0) AND (patient_pay_amount >= (0)::numeric) AND (total_rx_cost_amount >= (0)::numeric))),
    CONSTRAINT "fk_prescription_drug_events_beneficiary" FOREIGN KEY (beneficiary_id) REFERENCES beneficiaries(id) ON DELETE CASCADE
);
CREATE INDEX ix_pde_beneficiary ON public.prescription_drug_events USING btree (beneficiary_id);
COMMENT ON TABLE public."prescription_drug_events" IS 'DE1_0_2008_to_2010_Prescription_Drug_Events';
COMMENT ON COLUMN public."prescription_drug_events"."pde_id" IS 'PDE_ID';
COMMENT ON COLUMN public."prescription_drug_events"."service_date" IS 'SRVC_DT';
COMMENT ON COLUMN public."prescription_drug_events"."product_service_id" IS 'PROD_SRVC_ID (NDC)';
COMMENT ON COLUMN public."prescription_drug_events"."quantity_dispensed" IS 'QTY_DSPNSD_NUM';
COMMENT ON COLUMN public."prescription_drug_events"."days_supply" IS 'DAYS_SUPLY_NUM';
COMMENT ON COLUMN public."prescription_drug_events"."patient_pay_amount" IS 'PTNT_PAY_AMT';
COMMENT ON COLUMN public."prescription_drug_events"."total_rx_cost_amount" IS 'TOT_RX_CST_AMT';

COMMIT;
