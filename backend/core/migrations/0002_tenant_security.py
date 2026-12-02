from django.db import migrations

SQL = """
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO nexora_runtime, nexora_control;
GRANT SELECT ON core_user TO nexora_runtime;
GRANT UPDATE (last_login) ON core_user TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON django_session, core_loginattempt TO nexora_runtime;
GRANT SELECT ON core_reseller TO nexora_runtime;
GRANT UPDATE (id) ON core_reseller TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE ON core_customer TO nexora_runtime;
GRANT SELECT, INSERT ON core_auditlog TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE ON core_user, core_reseller TO nexora_control;
GRANT SELECT ON core_customer TO nexora_control;
GRANT SELECT, INSERT ON core_auditlog TO nexora_control;

ALTER TABLE core_reseller ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_reseller FORCE ROW LEVEL SECURITY;
CREATE POLICY reseller_tenant ON core_reseller TO nexora_runtime
    USING (id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY reseller_control ON core_reseller TO nexora_control, nexora_owner USING (true) WITH CHECK (true);
ALTER TABLE core_customer ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_customer FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_tenant ON core_customer TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY customer_control ON core_customer TO nexora_control, nexora_owner USING (true) WITH CHECK (true);
ALTER TABLE core_auditlog ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_auditlog FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_tenant ON core_auditlog TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid)
    WITH CHECK (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY audit_control ON core_auditlog TO nexora_control, nexora_owner USING (true) WITH CHECK (true);
ALTER TABLE core_auditlog ADD CONSTRAINT audit_customer_same_tenant
    FOREIGN KEY (reseller_id, customer_id) REFERENCES core_customer (reseller_id, id)
    DEFERRABLE INITIALLY IMMEDIATE;
CREATE FUNCTION nexora_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Audit records are immutable';
END;
$$;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON core_auditlog
    FOR EACH ROW EXECUTE FUNCTION nexora_audit_immutable();
"""


class Migration(migrations.Migration):
    dependencies = [("core", "0001_initial"), ("sessions", "0001_initial")]
    operations = [migrations.RunSQL(SQL)]
