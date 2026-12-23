from django.db import models


class GeoWilaya(models.Model):
    code = models.CharField(max_length=2, primary_key=True)
    name_ar = models.CharField(max_length=120)
    name_fr = models.CharField(max_length=120)

    class Meta:
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} - {self.name_ar}"


class GeoCommune(models.Model):
    code = models.CharField(max_length=10, primary_key=True)
    wilaya = models.ForeignKey(GeoWilaya, on_delete=models.CASCADE, related_name="communes")
    name_ar = models.CharField(max_length=160)
    name_fr = models.CharField(max_length=160)

    class Meta:
        ordering = ["code"]
        indexes = [models.Index(fields=["wilaya", "code"])]

    def __str__(self):
        return f"{self.code} - {self.name_ar}"
