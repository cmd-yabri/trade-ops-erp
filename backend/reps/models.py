from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models


class RepProfile(models.Model):
    """A sales representative's setup: the car he sells from and his monthly sales target.

    A rep is a user with role REP. He sees only his own sales, clients and car; the owner follows his progress.
    """

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="rep_profile")
    car = models.ForeignKey("locations.Car", null=True, blank=True, on_delete=models.SET_NULL, related_name="reps")
    monthly_target = models.DecimalField(max_digits=14, decimal_places=2, default=Decimal("0"),
                                         validators=[MinValueValidator(Decimal("0"))])
    phone = models.CharField(max_length=50, blank=True)
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        db_table = "rep_profile"
