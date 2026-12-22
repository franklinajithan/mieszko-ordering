BEGIN;
CREATE TABLE IF NOT EXISTS mrms_delivery.catalogue_followups (
 import_id bigint NOT NULL,
 source_row integer NOT NULL,
 version integer NOT NULL CHECK(version>0),
 stage text NOT NULL CHECK(stage IN ('draft','approved','ho_confirmed','download_failed','downloaded','rescan_verified')),
 proposal jsonb NOT NULL CHECK(jsonb_typeof(proposal)='object'),
 assigned_code text CHECK(assigned_code IS NULL OR length(assigned_code) BETWEEN 1 AND 100),
 evidence_ref text CHECK(evidence_ref IS NULL OR length(evidence_ref) BETWEEN 1 AND 200),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
 rescan_import bigint,
 rescan_row integer,
 actor bigint NOT NULL REFERENCES mrms_identity.users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(import_id,source_row,version),
 FOREIGN KEY(import_id,source_row) REFERENCES mrms_delivery.observations(import_id,source_row),
 FOREIGN KEY(rescan_import,rescan_row) REFERENCES mrms_delivery.observations(import_id,source_row),
 CHECK((rescan_import IS NULL)=(rescan_row IS NULL)),
 CHECK((stage='rescan_verified')=(rescan_import IS NOT NULL)),
 CHECK(stage NOT IN ('ho_confirmed','download_failed','downloaded','rescan_verified') OR assigned_code IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS mrms_catalogue_followup_stage_idx ON mrms_delivery.catalogue_followups(stage,import_id,source_row,version DESC);
COMMIT;
