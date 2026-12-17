-- A journal and every line must originate in one transaction.
ALTER TABLE journals ADD COLUMN creation_xid xid8;
CREATE FUNCTION set_journal_xid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.creation_xid := pg_current_xact_id();
  RETURN NEW;
END $$;
CREATE TRIGGER journal_xid BEFORE INSERT ON journals FOR EACH ROW EXECUTE FUNCTION set_journal_xid();

CREATE FUNCTION require_new_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM journals WHERE id=NEW.journal_id
             AND creation_xid IS DISTINCT FROM pg_current_xact_id()) THEN
    RAISE EXCEPTION 'Cannot append to a posted journal' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_sealed BEFORE INSERT ON journal_lines FOR EACH ROW EXECUTE FUNCTION require_new_journal();

CREATE FUNCTION require_journal_lines() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM journal_lines WHERE journal_id=NEW.id) THEN
    RAISE EXCEPTION 'Empty journal' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER journal_not_empty AFTER INSERT ON journals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_journal_lines();
