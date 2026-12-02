from django.db import migrations

SQL = """
GRANT SELECT ON core_purchaseorder TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE ON core_purchaseorder TO nexora_control;

ALTER TABLE core_purchaseorder ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_purchaseorder FORCE ROW LEVEL SECURITY;
CREATE POLICY purchaseorder_tenant ON core_purchaseorder TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY purchaseorder_control ON core_purchaseorder TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_purchaseorder ADD CONSTRAINT purchaseorder_customer_same_tenant
    FOREIGN KEY (reseller_id, customer_id) REFERENCES core_customer (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE core_purchaseorder ADD CONSTRAINT purchaseorder_reserve_same_tenant
    FOREIGN KEY (reseller_id, reserve_journal_id) REFERENCES core_walletjournal (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE core_purchaseorder ADD CONSTRAINT purchaseorder_settlement_same_tenant
    FOREIGN KEY (reseller_id, settlement_journal_id) REFERENCES core_walletjournal (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;
"""


class Migration(migrations.Migration):
    dependencies = [("core", "0007_purchaseorder")]
    operations = [migrations.RunSQL(SQL)]
