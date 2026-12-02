from django.db import migrations

SQL = """
GRANT SELECT ON core_resellerplanpolicy, core_telegrambot, core_telegramupdatelog TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON core_resellerplanpolicy TO nexora_control;
GRANT SELECT, INSERT, UPDATE ON core_telegrambot TO nexora_control;
GRANT SELECT, INSERT ON core_telegramupdatelog TO nexora_control;

ALTER TABLE core_resellerplanpolicy ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_resellerplanpolicy FORCE ROW LEVEL SECURITY;
CREATE POLICY planpolicy_tenant ON core_resellerplanpolicy TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY planpolicy_control ON core_resellerplanpolicy TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_telegrambot ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_telegrambot FORCE ROW LEVEL SECURITY;
CREATE POLICY telegrambot_tenant ON core_telegrambot TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY telegrambot_control ON core_telegrambot TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_telegramupdatelog ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_telegramupdatelog FORCE ROW LEVEL SECURITY;
CREATE POLICY telegramupdatelog_tenant ON core_telegramupdatelog TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY telegramupdatelog_control ON core_telegramupdatelog TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_telegramupdatelog ADD CONSTRAINT telegram_updatelog_bot_same_tenant
    FOREIGN KEY (reseller_id, bot_id) REFERENCES core_telegrambot (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;
"""


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0009_customer_telegram_id_telegrambot_telegramupdatelog_and_more"),
    ]
    operations = [migrations.RunSQL(SQL)]
