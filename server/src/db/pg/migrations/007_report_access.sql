CREATE TABLE report_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email=lower(email)),
  role text NOT NULL CHECK (role IN ('accountant','reviewer')),
  code_hash text UNIQUE,
  invited_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '48 hours',
  member_id text REFERENCES users(id) ON DELETE CASCADE,
  accepted_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX report_access_current ON report_access(company_id,email) WHERE revoked_at IS NULL;
CREATE INDEX report_access_member ON report_access(member_id,company_id) WHERE revoked_at IS NULL;
