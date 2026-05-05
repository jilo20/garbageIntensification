from django.urls import path
from .views import (
    MobileIngestView, 
    ReportListView, 
    AlertListView, 
    GenerateAIReportView, 
    TestBroadcastView
)

urlpatterns = [
    path('mobile/ingest/', MobileIngestView.as_view(), name='mobile_ingest'),
    path('reports/', ReportListView.as_view(), name='report_list'),
    path('alerts/', AlertListView.as_view(), name='alert_list'),
    path('alerts/<int:pk>/analyze/', GenerateAIReportView.as_view(), name='alert_analyze'),
    path('test-broadcast/', TestBroadcastView.as_view(), name='test_broadcast'),
]
