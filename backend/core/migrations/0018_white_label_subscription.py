from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0017_extra_user_pricing"),
    ]

    operations = [
        migrations.AddField(
            model_name="reseller",
            name="subscription_brand",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="customer",
            name="subscription_token",
            field=models.CharField(blank=True, max_length=64, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="upstream_subscription_url",
            field=models.TextField(blank=True, default=""),
        ),
    ]
