import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.geo.models import GeoCommune, GeoWilaya


class Command(BaseCommand):
    help = "Load the verified 69-wilaya / 1,541-commune dataset from data/geo."

    def handle(self, *args, **options):
        geo_dir = Path(settings.REPO_ROOT) / "data" / "geo"
        wilayas = json.loads((geo_dir / "wilayas.json").read_text(encoding="utf-8"))
        communes = json.loads((geo_dir / "communes.json").read_text(encoding="utf-8"))
        with transaction.atomic():
            for w in wilayas:
                GeoWilaya.objects.update_or_create(
                    code=w["code"], defaults={"name_ar": w["name_ar"], "name_fr": w["name_fr"]}
                )
            for c in communes:
                GeoCommune.objects.update_or_create(
                    code=c["code"],
                    defaults={
                        "wilaya_id": c["wilaya_code"],
                        "name_ar": c["name_ar"],
                        "name_fr": c["name_fr"],
                    },
                )
        self.stdout.write(f"Loaded {GeoWilaya.objects.count()} wilayas, {GeoCommune.objects.count()} communes.")
