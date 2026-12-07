-- CivicTrack Supabase Database Schema Migration
-- Run this script in the Supabase SQL Editor (Dashboard -> SQL Editor -> New Query)

-- 1. Enable pgcrypto for UUID generation if not already enabled
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Wards Table
CREATE TABLE IF NOT EXISTS wards (
  id SERIAL PRIMARY KEY,
  ward_no INTEGER UNIQUE,
  name TEXT NOT NULL,
  short_code TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  color TEXT DEFAULT '#4c8d79',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Users Table (Email & Password + Role based)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen', 'admin', 'staff')),
  ward_id INTEGER REFERENCES wards(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_ward_id ON users(ward_id);

-- 4. Complaints Table
CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  ward_id INTEGER NOT NULL REFERENCES wards(id) ON DELETE RESTRICT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  location_note TEXT NOT NULL DEFAULT '',
  reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reporter_name TEXT,
  status TEXT NOT NULL DEFAULT 'Reported' CHECK (status IN ('Reported', 'In progress', 'Awaiting verification', 'Closed')),
  photo_url TEXT,
  fix_note TEXT,
  fix_photo_url TEXT,
  fixed_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  round INTEGER NOT NULL DEFAULT 1,
  simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_complaints_ward_id ON complaints(ward_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
CREATE INDEX IF NOT EXISTS idx_complaints_created_at ON complaints(created_at DESC);

-- 5. Complaint Status Log (Audit Chain with Previous Hash and Entry Hash)
CREATE TABLE IF NOT EXISTS complaint_status_log (
  id BIGSERIAL PRIMARY KEY,
  sequence INTEGER NOT NULL,
  complaint_id TEXT REFERENCES complaints(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  detail TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  previous_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_status_log_complaint_id ON complaint_status_log(complaint_id);
CREATE INDEX IF NOT EXISTS idx_status_log_sequence ON complaint_status_log(sequence ASC);

-- IMMUTABILITY ENFORCEMENT:
-- Trigger to strictly forbid any UPDATE or DELETE operations on complaint_status_log
CREATE OR REPLACE FUNCTION prevent_complaint_status_log_modifications()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit violation: UPDATE and DELETE operations are strictly forbidden on complaint_status_log.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_status_log_updates_deletes ON complaint_status_log;
CREATE TRIGGER trg_prevent_status_log_updates_deletes
BEFORE UPDATE OR DELETE ON complaint_status_log
FOR EACH ROW
EXECUTE FUNCTION prevent_complaint_status_log_modifications();

-- 6. Verifications Table (Citizen confirmations / disputes)
CREATE TABLE IF NOT EXISTS verifications (
  id BIGSERIAL PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT,
  confirmed BOOLEAN NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  round INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verifications_complaint_id ON verifications(complaint_id);
CREATE INDEX IF NOT EXISTS idx_verifications_user_id ON verifications(user_id);

-- 7. Ward Scores Table (Daily Snapshots)
CREATE TABLE IF NOT EXISTS ward_scores (
  id BIGSERIAL PRIMARY KEY,
  ward_id INTEGER NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  score NUMERIC(5,2) NOT NULL,
  resolution_rate NUMERIC(6,4) NOT NULL DEFAULT 0,
  speed_factor NUMERIC(6,4) NOT NULL DEFAULT 0,
  dispute_penalty NUMERIC(6,4) NOT NULL DEFAULT 0,
  total_complaints INTEGER NOT NULL DEFAULT 0,
  closed_complaints INTEGER NOT NULL DEFAULT 0,
  avg_resolution_days NUMERIC(6,2),
  simulated BOOLEAN NOT NULL DEFAULT FALSE,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ward_scores_ward_day UNIQUE (ward_id, day)
);

CREATE INDEX IF NOT EXISTS idx_ward_scores_day ON ward_scores(day DESC);
CREATE INDEX IF NOT EXISTS idx_ward_scores_ward ON ward_scores(ward_id);

-- 8. Storage bucket setup for photos
INSERT INTO storage.buckets (id, name, public)
VALUES ('complaints', 'complaints', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- Policy to allow public reads from the complaints bucket
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'objects' AND policyname = 'Public Access Complaints'
  ) THEN
    CREATE POLICY "Public Access Complaints" 
    ON storage.objects FOR SELECT 
    USING (bucket_id = 'complaints');
  END IF;
  
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'objects' AND policyname = 'Allow Uploads Complaints'
  ) THEN
    CREATE POLICY "Allow Uploads Complaints" 
    ON storage.objects FOR INSERT 
    WITH CHECK (bucket_id = 'complaints');
  END IF;
END $$;

