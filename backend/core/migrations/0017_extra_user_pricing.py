from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0016_bot_customization_and_direct_portfolio"),
    ]

    operations = [
        migrations.AddField(
            model_name="planrule",
            name="extra_user_wholesale_price_toman",
            field=models.BigIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="resellerplanpolicy",
            name="extra_user_retail_price_toman",
            field=models.BigIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="purchaseorder",
            name="extra_users_count",
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="purchaseorder",
            name="extra_user_surcharge_toman",
            field=models.BigIntegerField(default=0),
        ),
        migrations.AddConstraint(
            model_name="planrule",
            constraint=models.CheckConstraint(
                condition=models.Q(("extra_user_wholesale_price_toman__gte", 0)),
                name="plan_rule_extra_user_nonnegative",
            ),
        ),
        migrations.AddConstraint(
            model_name="resellerplanpolicy",
            constraint=models.CheckConstraint(
                condition=models.Q(("extra_user_retail_price_toman__gte", 0)),
                name="plan_policy_extra_user_nonnegative",
            ),
        ),
        migrations.AddConstraint(
            model_name="purchaseorder",
            constraint=models.CheckConstraint(
                condition=models.Q(("extra_users_count__lte", 20)),
                name="purchase_order_extra_users_bound",
            ),
        ),
        migrations.AddConstraint(
            model_name="purchaseorder",
            constraint=models.CheckConstraint(
                condition=models.Q(("extra_user_surcharge_toman__gte", 0)),
                name="purchase_order_extra_surcharge_nonnegative",
            ),
        ),
    ]
