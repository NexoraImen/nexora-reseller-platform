from django.db import migrations

SQL = """
UPDATE core_purchaseorder
SET wholesale_price_toman = amount_toman,
    retail_price_toman = amount_toman,
    profit_toman = 0
WHERE wholesale_price_toman = 0 AND retail_price_toman = 0 AND amount_toman > 0;

GRANT SELECT ON core_planrule TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON core_planrule TO nexora_control;

GRANT SELECT ON core_planpricehistory TO nexora_runtime;
GRANT SELECT, INSERT ON core_planpricehistory TO nexora_control;

ALTER TABLE core_planpricehistory ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_planpricehistory FORCE ROW LEVEL SECURITY;
CREATE POLICY planpricehistory_tenant ON core_planpricehistory TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY planpricehistory_control ON core_planpricehistory TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

GRANT SELECT ON core_telegramconversationstate TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON core_telegramconversationstate TO nexora_control;

ALTER TABLE core_telegramconversationstate ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_telegramconversationstate FORCE ROW LEVEL SECURITY;
CREATE POLICY telegramstate_tenant ON core_telegramconversationstate TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY telegramstate_control ON core_telegramconversationstate TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_telegramconversationstate ADD CONSTRAINT telegram_state_bot_same_tenant
    FOREIGN KEY (reseller_id, bot_id) REFERENCES core_telegrambot (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;
"""


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0011_pricing_groups_snapshots_and_bot_ops"),
    ]
    operations = [migrations.RunSQL(SQL)]
