from django.db import migrations

SQL = """
GRANT SELECT ON core_walletrechargerequest TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE ON core_walletrechargerequest TO nexora_control;
ALTER TABLE core_walletrechargerequest ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_walletrechargerequest FORCE ROW LEVEL SECURITY;
CREATE POLICY recharge_tenant ON core_walletrechargerequest TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY recharge_control ON core_walletrechargerequest TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);
ALTER TABLE core_walletrechargerequest ADD CONSTRAINT recharge_journal_same_tenant
    FOREIGN KEY (reseller_id, journal_id) REFERENCES core_walletjournal (reseller_id, id);
CREATE FUNCTION nexora_guard_recharge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'recharge requests cannot be deleted';
    END IF;
    IF OLD.status <> 'pending'
       OR NEW.status NOT IN ('approved', 'rejected')
       OR ROW(NEW.id, NEW.reseller_id, NEW.requested_by_id, NEW.amount_toman, NEW.reference, NEW.note, NEW.created_at)
          IS DISTINCT FROM
          ROW(OLD.id, OLD.reseller_id, OLD.requested_by_id, OLD.amount_toman, OLD.reference, OLD.note, OLD.created_at) THEN
        RAISE EXCEPTION 'recharge request history is immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER recharge_history_guard BEFORE UPDATE OR DELETE ON core_walletrechargerequest
    FOR EACH ROW EXECUTE FUNCTION nexora_guard_recharge();
"""


class Migration(migrations.Migration):
    dependencies = [("core", "0013_wallet_recharge_requests")]
    operations = [migrations.RunSQL(SQL)]
