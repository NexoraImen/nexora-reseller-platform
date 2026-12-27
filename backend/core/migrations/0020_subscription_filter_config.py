from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0019_subscription_template"),
    ]

    operations = [
        migrations.AddField(
            model_name="reseller",
            name="subscription_filter",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
