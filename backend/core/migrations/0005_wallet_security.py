from django.db import migrations

SQL = """
GRANT SELECT ON core_walletaccount, core_walletjournal, core_walletentry TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE ON core_walletaccount TO nexora_control;
GRANT SELECT, INSERT ON core_walletjournal, core_walletentry TO nexora_control;

ALTER TABLE core_walletaccount ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_walletaccount FORCE ROW LEVEL SECURITY;
CREATE POLICY walletaccount_tenant ON core_walletaccount TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY walletaccount_control ON core_walletaccount TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_walletjournal ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_walletjournal FORCE ROW LEVEL SECURITY;
CREATE POLICY walletjournal_tenant ON core_walletjournal TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY walletjournal_control ON core_walletjournal TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_walletentry ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_walletentry FORCE ROW LEVEL SECURITY;
CREATE POLICY walletentry_tenant ON core_walletentry TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY walletentry_control ON core_walletentry TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_walletentry ADD CONSTRAINT wallet_entry_journal_same_tenant
    FOREIGN KEY (reseller_id, journal_id) REFERENCES core_walletjournal (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE core_walletentry ADD CONSTRAINT wallet_entry_account_same_tenant
    FOREIGN KEY (reseller_id, account_id) REFERENCES core_walletaccount (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;

CREATE FUNCTION nexora_wallet_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Wallet ledger records are immutable';
END;
$$;

CREATE TRIGGER wallet_journal_immutable BEFORE UPDATE OR DELETE ON core_walletjournal
    FOR EACH ROW EXECUTE FUNCTION nexora_wallet_immutable();

CREATE TRIGGER wallet_entry_immutable BEFORE UPDATE OR DELETE ON core_walletentry
    FOR EACH ROW EXECUTE FUNCTION nexora_wallet_immutable();

CREATE FUNCTION nexora_wallet_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    entry_count integer;
    debit_total bigint;
    credit_total bigint;
    currency_count integer;
    journal_currency text;
    distinct_currency text;
BEGIN
    SELECT j.currency INTO journal_currency
    FROM core_walletjournal j
    WHERE j.id = NEW.journal_id;

    SELECT
        COUNT(*),
        COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE 0 END), 0),
        COUNT(DISTINCT a.currency),
        MIN(a.currency)
    INTO entry_count, debit_total, credit_total, currency_count, distinct_currency
    FROM core_walletentry e
    JOIN core_walletaccount a ON a.id = e.account_id
    WHERE e.journal_id = NEW.journal_id;

    IF entry_count < 2 THEN
        RAISE EXCEPTION 'Wallet journal % requires at least two entries', NEW.journal_id;
    END IF;
    IF debit_total <> credit_total THEN
        RAISE EXCEPTION 'Wallet journal % is unbalanced (debit=%, credit=%)', NEW.journal_id, debit_total, credit_total;
    END IF;
    IF currency_count <> 1 OR distinct_currency <> journal_currency THEN
        RAISE EXCEPTION 'Wallet journal % has mismatched currency', NEW.journal_id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER wallet_entry_journal_balanced
    AFTER INSERT ON core_walletentry
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION nexora_wallet_journal_balanced();
"""


class Migration(migrations.Migration):
    dependencies = [("core", "0004_customer_connectix_client_id_and_more")]
    operations = [migrations.RunSQL(SQL)]
