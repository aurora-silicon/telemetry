-- Counters only. No table here holds a report.
CREATE TABLE install_counts (
  bucket TEXT NOT NULL,   -- UTC day (YYYY-MM-DD) for totals, UTC month (YYYY-MM) for everything else
  dim TEXT NOT NULL,
  value TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (bucket, dim, value)
) WITHOUT ROWID;

-- Random report IDs, kept for 7 days so a retry is not counted twice.
CREATE TABLE install_seen (
  report_id TEXT PRIMARY KEY,
  day TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX install_seen_day ON install_seen (day);
