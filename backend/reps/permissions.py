"""Deny by default for sales reps: they may only reach the few endpoints their screens use."""
import re

from rest_framework.permissions import BasePermission

from user.models import Role

READ = ("GET", "HEAD", "OPTIONS")
# (method group, path regex). Everything not listed is closed to reps.
ALLOWED = [
    (None, r"^/api/orders/sales/"),                      # their sales, payments, returns, finalizing
    (None, r"^/api/accounts/"),                          # their clients
    (READ, r"^/api/inventory/(products|categories)/"),   # product list (stock shown is the car's)
    (READ, r"^/api/locations/branches/"),                # branch names only (the app asks when the module is on)
    (READ, r"^/api/reps/me/"),                           # their own progress
    (None, r"^/api/user/(me|getuserinfo|change-password)/"),
    (READ, r"^/api/system/(company|features|info)/"),
    (READ, r"^/api/(license|health)/"),
]


class RepAllowlist(BasePermission):
    message = "هذه الصفحة غير متاحة لحساب المندوب."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated) or user.is_superuser or getattr(user, "role", "") != Role.REP:
            return True
        for methods, pattern in ALLOWED:
            if (methods is None or request.method in methods) and re.match(pattern, request.path):
                return True
        return False
