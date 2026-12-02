from django.db import migrations

SQL = """
GRANT INSERT, UPDATE ON core_customer TO nexora_control;
"""


class Migration(migrations.Migration):
    dependencies = [("core", "0005_wallet_security")]
    operations = [
        migrations.RunSQL(
            SQL,
            "REVOKE INSERT, UPDATE ON core_customer FROM nexora_control;",
        )
    ]
