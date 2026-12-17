ALTER TABLE users ADD COLUMN session_version integer NOT NULL DEFAULT 0;
CREATE INDEX journal_sources_workspace_company ON journal_sources(workspace_id,company_id);
