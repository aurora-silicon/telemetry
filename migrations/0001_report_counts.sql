-- Counters only. No table here holds a report.
CREATE TABLE report_counts (
  bucket TEXT NOT NULL,   -- UTC day (YYYY-MM-DD) for totals, UTC month (YYYY-MM) for everything else
  dim TEXT NOT NULL,
  value TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (bucket, dim, value)
) WITHOUT ROWID;

-- The totals as last published, one row for installs and one for first boots.
CREATE TABLE report_public (
  section TEXT PRIMARY KEY,
  reports INTEGER NOT NULL,     -- how many reports these totals cover
  published_at TEXT NOT NULL,
  body TEXT NOT NULL
) WITHOUT ROWID;

-- Random report IDs, kept for 7 days so a retry is not counted twice.
CREATE TABLE report_seen (
  report_id TEXT PRIMARY KEY,
  day TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX report_seen_day ON report_seen (day);
