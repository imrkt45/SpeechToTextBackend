CREATE TABLE IF NOT EXISTS transcriptions (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  language VARCHAR(16) NOT NULL DEFAULT 'auto',
  detected_language VARCHAR(16),
  duration_seconds NUMERIC(10, 2) NOT NULL DEFAULT 0,
  source VARCHAR(16) NOT NULL DEFAULT 'live' CHECK (source IN ('live', 'manual')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transcriptions_created_at ON transcriptions (created_at DESC);

CREATE TABLE IF NOT EXISTS transcription_segments (
  id SERIAL PRIMARY KEY,
  transcription_id INTEGER NOT NULL REFERENCES transcriptions (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  start_ms INTEGER NOT NULL DEFAULT 0,
  end_ms INTEGER NOT NULL DEFAULT 0,
  detected_language VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_segments_transcription ON transcription_segments (transcription_id, position);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_transcriptions_updated_at ON transcriptions;

CREATE TRIGGER trg_transcriptions_updated_at
BEFORE UPDATE ON transcriptions
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
