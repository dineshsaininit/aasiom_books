ALTER TABLE report_access DROP CONSTRAINT report_access_role_check;
ALTER TABLE report_access ADD CONSTRAINT report_access_role_check CHECK (role IN ('accountant','reviewer','sales','purchases','administrator'));

CREATE TABLE team_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  grant_id uuid NOT NULL REFERENCES report_access(id),
  submitted_by text NOT NULL REFERENCES users(id),
  action_key uuid NOT NULL,
  document_type text NOT NULL CHECK (document_type IN ('invoices','bills')),
  payload jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_at timestamptz,
  decided_by text REFERENCES users(id),
  decision_note text,
  draft_id text,
  CHECK (decided_by IS DISTINCT FROM submitted_by),
  UNIQUE (workspace_id,submitted_by,action_key)
);
CREATE INDEX team_request_history ON team_requests(workspace_id,submitted_at DESC);
