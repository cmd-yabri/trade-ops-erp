"""What a sales rep may see: his own orders and clients, and the stock of his car."""
from user.models import Role

from .models import RepProfile


def rep_user(request):
    """The logged-in user when he is a sales rep, else None (owner and staff see everything)."""
    user = getattr(request, "user", None)
    if user is not None and user.is_authenticated and not user.is_superuser and getattr(user, "role", "") == Role.REP:
        return user
    return None


def rep_car(user):
    profile = RepProfile.objects.filter(user=user).select_related("car").first()
    return profile.car if profile else None


def scope_orders(qs, request):
    rep = rep_user(request)
    return qs.filter(rep=rep) if rep else qs


def scope_accounts(qs, request):
    rep = rep_user(request)
    return qs.filter(rep=rep) if rep else qs
