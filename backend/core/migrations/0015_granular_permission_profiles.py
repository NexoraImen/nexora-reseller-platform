from django.db import migrations

ADDITIONAL = [
    "subscriptions.read",
    "subscriptions.create",
    "subscriptions.renew",
    "subscriptions.manage",
    "plans.read",
    "plans.price",
    "wallet.read",
    "wallet.recharge",
    "orders.read",
    "bot.manage",
    "reports.read",
]
BASIC = [
    "subscriptions.read",
    "subscriptions.create",
    "plans.read",
    "wallet.read",
    "wallet.recharge",
    "orders.read",
]


def expand_existing_profiles(apps, schema_editor):
    Reseller = apps.get_model("core", "Reseller")
    alias = schema_editor.connection.alias
    for tenant in Reseller.objects.using(alias).all().iterator():
        old = set(tenant.permissions)
        if old == {"customers.read", "customers.create", "customers.update", "customers.archive"}:
            additions = ADDITIONAL
        elif old == {"customers.read", "customers.create"}:
            additions = BASIC
        else:
            continue  # Custom scopes need explicit new grants; never grant all.
        tenant.permissions = list(dict.fromkeys([*tenant.permissions, *additions]))
        tenant.save(using=alias, update_fields=["permissions"])


class Migration(migrations.Migration):
    dependencies = [("core", "0014_recharge_request_security")]
    operations = [migrations.RunPython(expand_existing_profiles, migrations.RunPython.noop)]
