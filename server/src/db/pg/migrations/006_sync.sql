ALTER TABLE workspaces ADD COLUMN revision bigint NOT NULL DEFAULT 0;
CREATE TABLE sync_commands (
  workspace_id text REFERENCES workspaces(id) ON DELETE CASCADE,
  command_id text NOT NULL, digest text NOT NULL, revision bigint NOT NULL, operations integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,command_id)
);
CREATE TABLE schedule_runs (
  workspace_id text REFERENCES workspaces(id) ON DELETE CASCADE,
  profile_id text NOT NULL, due_date date NOT NULL, record_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,profile_id,due_date)
);
INSERT INTO schedule_runs(workspace_id,profile_id,due_date,record_id)
SELECT workspace_id,data->>'fromRecurring',(data->>'date')::date,id FROM records
WHERE collection IN ('expenses','bills','invoices') AND data->>'fromRecurring' IS NOT NULL
AND data->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS journal_dates_idx ON journals(company_id,entry_date,posted_at);
CREATE INDEX IF NOT EXISTS journal_reversals_idx ON journals(reverses_journal_id) WHERE reverses_journal_id IS NOT NULL;
