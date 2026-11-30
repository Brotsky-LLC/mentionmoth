// Retain one durable receipt for the pair. Deleting either run leaves a tombstone instead of permitting duplicate charges.
module.exports = `
CREATE TABLE IF NOT EXISTS search_comparison_requests (
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  fingerprint text NOT NULL,
  total_per_run integer NOT NULL CHECK (total_per_run > 0),
  off_run_id text REFERENCES runs(id) ON DELETE SET NULL,
  on_run_id text REFERENCES runs(id) ON DELETE SET NULL,
  PRIMARY KEY (project_id, request_key)
);
`;
