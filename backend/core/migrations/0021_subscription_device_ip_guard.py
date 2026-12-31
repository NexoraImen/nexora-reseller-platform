import uuid

import django.db.models.deletion
from django.db import migrations, models

RLS_SQL = """
GRANT SELECT ON core_customersubdevice, core_customersubaccesslog TO nexora_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON core_customersubdevice, core_customersubaccesslog TO nexora_control;
ALTER TABLE core_customersubdevice ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_customersubdevice FORCE ROW LEVEL SECURITY;
CREATE POLICY subdevice_tenant ON core_customersubdevice TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY subdevice_control ON core_customersubdevice TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);

ALTER TABLE core_customersubaccesslog ENABLE ROW LEVEL SECURITY;
ALTER TABLE core_customersubaccesslog FORCE ROW LEVEL SECURITY;
CREATE POLICY subaccesslog_tenant ON core_customersubaccesslog TO nexora_runtime
    USING (reseller_id = nullif(current_setting('nexora.reseller_id', true), '')::uuid);
CREATE POLICY subaccesslog_control ON core_customersubaccesslog TO nexora_control, nexora_owner
    USING (true) WITH CHECK (true);
"""


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0020_subscription_filter_config"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="max_sub_devices",
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="customer",
            name="sub_guard_locked",
            field=models.BooleanField(default=False),
        ),
        migrations.CreateModel(
            name="CustomerSubDevice",
            fields=[
                (
                    "id",
                    models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False),
                ),
                (
                    "lock_type",
                    models.CharField(
                        choices=[("hwid", "شناسه سخت‌افزاری (HWID)"), ("ip", "نشانی IP")],
                        max_length=8,
                    ),
                ),
                ("identifier", models.CharField(max_length=128)),
                ("last_ip", models.CharField(blank=True, default="", max_length=64)),
                ("app_name", models.CharField(blank=True, default="", max_length=64)),
                ("device_os", models.CharField(blank=True, default="", max_length=64)),
                ("device_model", models.CharField(blank=True, default="", max_length=96)),
                ("user_agent", models.CharField(blank=True, default="", max_length=160)),
                ("hit_count", models.PositiveIntegerField(default=1)),
                ("is_blocked", models.BooleanField(default=False)),
                ("first_seen_at", models.DateTimeField(auto_now_add=True)),
                ("last_seen_at", models.DateTimeField(auto_now=True)),
                (
                    "customer",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="sub_devices",
                        to="core.customer",
                    ),
                ),
                (
                    "reseller",
                    models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to="core.reseller"),
                ),
            ],
            options={
                "indexes": [
                    models.Index(
                        fields=["reseller", "customer", "-last_seen_at"],
                        name="core_custom_reselle_cd430f_idx",
                    )
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("customer", "lock_type", "identifier"),
                        name="customer_sub_device_unique_id",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="CustomerSubAccessLog",
            fields=[
                (
                    "id",
                    models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False),
                ),
                ("client_ip", models.CharField(blank=True, default="", max_length=64)),
                ("hwid", models.CharField(blank=True, default="", max_length=128)),
                ("app_name", models.CharField(blank=True, default="", max_length=64)),
                ("device_os", models.CharField(blank=True, default="", max_length=64)),
                ("device_model", models.CharField(blank=True, default="", max_length=96)),
                (
                    "action",
                    models.CharField(
                        choices=[
                            ("registered", "ثبت دستگاه/IP جدید"),
                            ("allowed", "دسترسی مجاز"),
                            ("blocked_locked", "مسدود (اشتراک قفل‌شده)"),
                            ("blocked_hwid_limit", "مسدود (سقف دستگاه HWID)"),
                            ("blocked_ip_limit", "مسدود (ورود با IP غیرمجاز)"),
                            ("blocked_happ_only", "مسدود (الزام اپلیکیشن Happ)"),
                            ("blocked_manual", "مسدود دستی"),
                        ],
                        max_length=32,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "customer",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="sub_access_logs",
                        to="core.customer",
                    ),
                ),
                (
                    "reseller",
                    models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to="core.reseller"),
                ),
            ],
            options={
                "indexes": [
                    models.Index(
                        fields=["reseller", "customer", "-created_at"],
                        name="core_custom_reselle_e32105_idx",
                    )
                ],
            },
        ),
        migrations.RunSQL(RLS_SQL),
    ]
