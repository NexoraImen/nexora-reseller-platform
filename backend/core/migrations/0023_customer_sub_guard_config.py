# Generated for Nexora Reseller Platform per-customer SubGuard configuration

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0022_remediation_integrity_and_indexes"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="sub_guard_config",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
