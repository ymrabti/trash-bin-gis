CREATE EXTENSION IF NOT EXISTS postgis;

-- Column order matters: the WFS-T XML built by the web app follows it.
CREATE TABLE bin (
  id          text PRIMARY KEY,                 -- client-generated id, so a bin and its attachments insert in one transaction
  code        text NOT NULL,
  type        text NOT NULL DEFAULT 'general' CHECK (type   IN ('general','recycling','organic','glass')),
  status      text NOT NULL DEFAULT 'ok'      CHECK (status IN ('ok','full','damaged')),
  capacity_l  integer CHECK (capacity_l IS NULL OR capacity_l > 0),
  notes       text,
  geom        geometry(Point, 4326) NOT NULL,
  version     integer NOT NULL DEFAULT 1,
  created_by  text,
  updated_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bin_geom_gix ON bin USING gist (geom);

CREATE TABLE attachment (
  id          text PRIMARY KEY,
  -- Deferred: GeoServer inserts bin and attachment in one WFS-T transaction, in
  -- hash order, so the bin row may be written after the attachment row.
  bin_id      text NOT NULL REFERENCES bin(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  kind        text NOT NULL CHECK (kind IN ('photo','video')),
  storage_key text NOT NULL,                    -- object key in MinIO; the file itself never touches GeoServer
  mime        text NOT NULL,
  size_bytes  bigint,
  uploaded_by text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachment_bin_idx ON attachment (bin_id);

-- Application users (not exposed through GeoServer)
CREATE TABLE app_user (
  username      text PRIMARY KEY,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('viewer','contributor','editor'))
);

-- Server-side bookkeeping: the client can never forge these fields.
CREATE FUNCTION bin_bookkeeping() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version    := 1;
    NEW.created_at := now();
    NEW.updated_at := now();
  ELSE
    NEW.id         := OLD.id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.version    := OLD.version + 1;   -- optimistic concurrency: WFS-T updates filter on the old version
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bin_bookkeeping BEFORE INSERT OR UPDATE ON bin
  FOR EACH ROW EXECUTE FUNCTION bin_bookkeeping();

-- The three authorization tiers, enforced by PostgreSQL
GRANT SELECT                 ON bin, attachment TO gs_ro, gs_contrib, gs_editor;
GRANT INSERT                 ON bin, attachment TO gs_contrib, gs_editor;
GRANT UPDATE, DELETE         ON bin, attachment TO gs_editor;
GRANT SELECT, INSERT, UPDATE ON app_user        TO webapp;

-- Sample data
INSERT INTO bin (id, code, type, status, capacity_l, notes, geom, created_by, updated_by) VALUES
 ('seed-0001','BIN-001','general',  'ok',      120,'Corner of the main square',     ST_SetSRID(ST_MakePoint(2.3470,48.8584),4326),'seed','seed'),
 ('seed-0002','BIN-002','recycling','full',    240,'Collected on Tuesdays',         ST_SetSRID(ST_MakePoint(2.3492,48.8591),4326),'seed','seed'),
 ('seed-0003','BIN-003','glass',    'ok',      180,NULL,                            ST_SetSRID(ST_MakePoint(2.3449,48.8577),4326),'seed','seed'),
 ('seed-0004','BIN-004','organic',  'damaged', 120,'Lid is broken',                 ST_SetSRID(ST_MakePoint(2.3511,48.8572),4326),'seed','seed'),
 ('seed-0005','BIN-005','general',  'ok',      120,'Next to the bus stop',          ST_SetSRID(ST_MakePoint(2.3436,48.8598),4326),'seed','seed'),
 ('seed-0006','BIN-006','recycling','ok',      240,NULL,                            ST_SetSRID(ST_MakePoint(2.3478,48.8561),4326),'seed','seed'),
 ('seed-0007','BIN-007','general',  'full',    120,'Overflowing on weekends',       ST_SetSRID(ST_MakePoint(2.3503,48.8606),4326),'seed','seed'),
 ('seed-0008','BIN-008','glass',    'ok',      180,NULL,                            ST_SetSRID(ST_MakePoint(2.3459,48.8609),4326),'seed','seed');
