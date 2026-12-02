from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("core", "0002_tenant_security")]
    operations = [
        migrations.RunSQL(
            "GRANT SELECT ON django_migrations TO nexora_runtime",
            "REVOKE SELECT ON django_migrations FROM nexora_runtime",
        )
    ]
