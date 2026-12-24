from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("funnels", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="funnel",
            name="theme_config",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="funnel",
            name="custom_css",
            field=models.TextField(blank=True, default=""),
        ),
    ]
