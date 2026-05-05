from rest_framework import serializers
from .models import WasteReport, TrashAlert

class ImageUploadSerializer(serializers.Serializer):
    """Validates the uploaded image file."""
    image = serializers.ImageField(required=True)

class MobileIngestSerializer(serializers.Serializer):
    """Validates data from mobile app."""
    image = serializers.ImageField(required=True)
    location = serializers.CharField(required=False, allow_blank=True, max_length=255)
    source_device = serializers.CharField(required=False, allow_blank=True, max_length=255)

class DetectionSerializer(serializers.Serializer):
    """Serializes a single detection result."""
    class_name = serializers.CharField()
    confidence = serializers.FloatField()
    bbox = serializers.ListField(child=serializers.FloatField(), min_length=4, max_length=4)

class WasteReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = WasteReport
        fields = '__all__'

class TrashAlertSerializer(serializers.ModelSerializer):
    class Meta:
        model = TrashAlert
        fields = '__all__'
