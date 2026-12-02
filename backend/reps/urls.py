from django.urls import path

from . import views

urlpatterns = [
    path("", views.rep_list),
    path("me/", views.my_summary),
    path("<uuid:pk>/", views.rep_detail),
]
