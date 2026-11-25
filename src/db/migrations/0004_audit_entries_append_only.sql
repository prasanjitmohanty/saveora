-- Custom SQL migration file, put your code below! ---- Audit entries are append-only: reject every UPDATE, DELETE and TRUNCATE.
CREATE FUNCTION "reject_audit_entry_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'audit_entries is append-only; % is not allowed', TG_OP
		USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "audit_entries_no_update_or_delete"
	BEFORE UPDATE OR DELETE ON "audit_entries"
	FOR EACH ROW EXECUTE FUNCTION "reject_audit_entry_change"();
--> statement-breakpoint
CREATE TRIGGER "audit_entries_no_truncate"
	BEFORE TRUNCATE ON "audit_entries"
	FOR EACH STATEMENT EXECUTE FUNCTION "reject_audit_entry_change"();
