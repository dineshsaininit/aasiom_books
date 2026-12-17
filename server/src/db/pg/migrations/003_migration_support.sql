-- Additive: supports workspace migration to the server ledger. Nothing existing is altered except one nullable column.
CREATE TABLE IF NOT EXISTS migration_batches (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  status       text NOT NULL CHECK (status IN ('dry_run','running','posted','rolled_back','failed')),
  report       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  rolled_back_at timestamptz
);

ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES companies(id);

-- One row per posted source document version; the unique key makes posting idempotent.
CREATE TABLE IF NOT EXISTS journal_sources (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id),
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  doc_type     text NOT NULL,
  doc_id       text NOT NULL,
  doc_version  integer NOT NULL DEFAULT 1 CHECK (doc_version > 0),
  journal_id   uuid NOT NULL REFERENCES journals(id),
  batch_id     uuid REFERENCES migration_batches(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, doc_type, doc_id, doc_version)
);
CREATE INDEX IF NOT EXISTS journal_sources_batch_idx ON journal_sources (batch_id);

-- Which invoice or bill each payment settles, and by how much (integer minor units).
CREATE TABLE IF NOT EXISTS payment_allocations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES companies(id),
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  payment_id   text NOT NULL,
  document_id  text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  journal_id   uuid REFERENCES journals(id),
  batch_id     uuid REFERENCES migration_batches(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_allocations_doc_idx ON payment_allocations (workspace_id, document_id);
