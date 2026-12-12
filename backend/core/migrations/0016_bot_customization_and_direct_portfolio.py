from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0015_granular_permission_profiles"),
    ]

    operations = [
        migrations.AddField(
            model_name="reseller",
            name="is_direct_admin",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="telegrambot",
            name="ui_config",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
