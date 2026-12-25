from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
        ("marketing", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="marketingevent",
            name="analytics_consent",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="marketingevent",
            name="marketing_consent",
            field=models.BooleanField(default=False),
        ),
        migrations.AlterField(
            model_name="marketingevent",
            name="event_name",
            field=models.CharField(
                choices=[
                    ("PageView", "Page view"), ("ViewContent", "View content"), ("AddToCart", "Add to cart"),
                    ("InitiateCheckout", "Initiate checkout"), ("AddPaymentInfo", "Add payment info"),
                    ("Purchase", "Purchase"), ("Lead", "Lead"),
                    ("OrderCreated", "Order created"), ("OrderConfirmed", "Order confirmed"),
                    ("OrderShipped", "Order shipped"), ("OrderDelivered", "Order delivered"),
                ],
                max_length=30,
            ),
        ),
        migrations.RunPython(
            lambda apps, schema_editor: apps.get_model("marketing", "MarketingEvent").objects.filter(consent=True).update(
                analytics_consent=True, marketing_consent=True
            ),
            migrations.RunPython.noop,
        ),
        migrations.CreateModel(
            name="VisitorConsent",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("visitor_id", models.CharField(max_length=64)),
                ("analytics", models.BooleanField(default=False)),
                ("marketing", models.BooleanField(default=False)),
                ("policy_version", models.CharField(default="1", max_length=20)),
                ("source", models.CharField(default="banner", max_length=20)),
                ("occurred_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("store", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="visitor_consents", to="accounts.store")),
            ],
            options={
                "ordering": ["-id"],
                "indexes": [models.Index(fields=["store", "visitor_id"], name="marketing_v_store_i_b207db_idx")],
            },
        ),
        migrations.AddConstraint(
            model_name="visitorconsent",
            constraint=models.UniqueConstraint(fields=("store", "visitor_id"), name="uniq_visitor_consent_per_store"),
        ),
    ]
