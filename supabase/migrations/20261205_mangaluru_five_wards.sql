-- Safe Mangaluru ward update. Preserves complaint, user, verification and audit rows.
-- Run once in Supabase SQL Editor after taking a normal database backup.
ALTER TABLE wards ADD COLUMN IF NOT EXISTS ward_no INTEGER;
ALTER TABLE wards ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS location_note TEXT NOT NULL DEFAULT '';
ALTER TABLE wards ALTER COLUMN lat DROP NOT NULL;
ALTER TABLE wards ALTER COLUMN lng DROP NOT NULL;
ALTER TABLE complaints ALTER COLUMN lat DROP NOT NULL;
ALTER TABLE complaints ALTER COLUMN lng DROP NOT NULL;

-- Keep any other historic ward rows (and their complaints) intact, but hide them
-- from the five-ward public selector/map/leaderboard.
UPDATE wards SET active = FALSE;

INSERT INTO wards (id, ward_no, name, short_code, lat, lng, active, color) VALUES
  (1, 1,  'Surathkal (West)',     'W01', NULL, NULL, TRUE, '#4c8d79'),
  (2, 18, 'Kavoor',               'W18', NULL, NULL, TRUE, '#599780'),
  (3, 31, 'Bejai',                'W31', NULL, NULL, TRUE, '#8cb49a'),
  (4, 48, 'Kankanady-Valencia',   'W48', NULL, NULL, TRUE, '#c8c295'),
  (5, 56, 'Mangaladevi',          'W56', NULL, NULL, TRUE, '#75a58e')
ON CONFLICT (id) DO UPDATE SET
  ward_no = EXCLUDED.ward_no,
  name = EXCLUDED.name,
  short_code = EXCLUDED.short_code,
  lat = NULL,
  lng = NULL,
  active = TRUE,
  color = EXCLUDED.color;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wards_ward_no ON wards (ward_no) WHERE ward_no IS NOT NULL;

-- These were generated demo pins in the fictional city. Clear only simulated
-- pins; actual citizen-submitted coordinates and all complaint records remain.
UPDATE complaints SET lat = NULL, lng = NULL WHERE simulated = TRUE;

-- Keep the existing officer account IDs, emails, passwords and ward assignments.
UPDATE users SET name = CASE ward_id
  WHEN 1 THEN 'Officer Surathkal (West)'
  WHEN 2 THEN 'Officer Kavoor'
  WHEN 3 THEN 'Officer Bejai'
  WHEN 4 THEN 'Officer Kankanady-Valencia'
  WHEN 5 THEN 'Officer Mangaladevi'
END
WHERE role IN ('admin', 'staff') AND ward_id BETWEEN 1 AND 5;

-- Keep serial ID allocation above inserted stable ward IDs.
SELECT setval(pg_get_serial_sequence('wards', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM wards), 5));
