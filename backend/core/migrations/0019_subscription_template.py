from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0018_white_label_subscription"),
    ]

    operations = [
        migrations.AddField(
            model_name="reseller",
            name="subscription_template",
            field=models.CharField(
                choices=[
                    ("obsidian-orb", "گوی ابسیدین"),
                    ("aurora-ribbon", "شفق قطبی"),
                    ("cyber-tunnel", "تونل نوری"),
                    ("porcelain-prism", "منشور روشن"),
                    ("solar-ring", "مدار طلایی"),
                ],
                default="obsidian-orb",
                max_length=32,
            ),
        ),
    ]
