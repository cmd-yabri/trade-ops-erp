from django.urls import path

from . import views

urlpatterns = [
    path("accounts/", views.account_list),
    path("accounts/<int:pk>/", views.account_detail),
    path("accounts/<int:pk>/ledger/", views.ledger),
    path("journal/", views.journal),
    path("entries/<int:pk>/", views.entry_detail),
    path("trial-balance/", views.trial_balance),
    path("statements/", views.statements),
    path("years/", views.years),
    path("years/<int:pk>/", views.year_detail),
    path("years/<int:pk>/close/", views.close_year),
    path("years/<int:pk>/reopen/", views.reopen_year),
]
