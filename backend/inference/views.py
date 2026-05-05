import base64
import io
import logging
import json
import urllib.request

import numpy as np
from django.conf import settings
from PIL import Image, ImageDraw
from rest_framework import status
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response
from rest_framework.views import APIView
from ultralytics import YOLO

from django.core.files.base import ContentFile
from rest_framework.generics import ListAPIView

from .models import WasteReport, TrashAlert
from .serializers import MobileIngestSerializer, WasteReportSerializer, TrashAlertSerializer
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)

# Singletons for models
_yolo_model = None

AI_API_KEY = "sk-ai-tOSjOYR5uHQDL-BxdXMtxxGPCSMk5M6VBE4omaoANkw"
AI_URL = "https://shapeshadows.tech/ai/v1/chat/completions"

def get_yolo_model():
    """Lazy-load the YOLO model singleton."""
    global _yolo_model
    if _yolo_model is None:
        logger.info("Loading YOLO model from %s", settings.YOLO_MODEL_PATH)
        _yolo_model = YOLO(settings.YOLO_MODEL_PATH)
    return _yolo_model

class MobileIngestView(APIView):
    """
    POST /api/inference/
    Accepts an image file from a mobile device, runs YOLO inference, 
    saves the results and imagery to the database, and returns success.
    """
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, *args, **kwargs):
        serializer = MobileIngestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        image_file = serializer.validated_data['image']
        location = serializer.validated_data.get('location', '')
        source_device = serializer.validated_data.get('source_device', '')

        try:
            # Read and validate image
            img_pil = Image.open(image_file).convert('RGB')

            # --- YOLO Inference ---
            yolo_model = get_yolo_model()
            yolo_results = yolo_model.predict(
                source=img_pil, 
                conf=0.5, 
                iou=0.2, 
                agnostic_nms=True, 
                verbose=False
            )
            yolo_result = yolo_results[0]

            detections = []
            width, height = img_pil.size
            
            mask_array = np.zeros((height, width), dtype=np.float32)
            buffer = int(0.05 * min(width, height))
            
            for box in yolo_result.boxes:
                conf = float(box.conf[0])
                cls_id = int(box.cls[0])
                
                xyxy = box.xyxy[0].tolist()
                
                detections.append({
                    'class_name': yolo_model.names[cls_id],
                    'confidence': round(conf, 4),
                    'bbox': [round(v, 2) for v in xyxy],
                })
                
                x1, y1, x2, y2 = map(int, xyxy)
                x1, y1 = max(0, x1 - buffer), max(0, y1 - buffer)
                x2, y2 = min(width, x2 + buffer), min(height, y2 + buffer)
                
                mask_array[y1:y2, x1:x2] += 1.0

            # Density Calculation
            raw_coverage = (np.sum(mask_array) / (width * height)) * 100
            intensification = 100 * (1 - np.exp(-3 * raw_coverage / 100))

            # Generate Images for DB
            annotated = yolo_result.plot()
            annotated_img = Image.fromarray(annotated[..., ::-1])
            
            visual_mask = (np.clip(mask_array, 0, 1) * 255).astype(np.uint8)
            visual_mask_img = Image.fromarray(visual_mask)

            # Helper to save PIL to ContentFile
            def get_content_file(image, filename):
                buffer = io.BytesIO()
                image.save(buffer, format='JPEG', quality=85)
                return ContentFile(buffer.getvalue(), name=filename)

            # Save to Database
            report = WasteReport(
                source_device=source_device,
                location=location,
                density_index=round(intensification, 2),
                total_objects=len(detections)
            )
            
            # Reset raw image pointer and save
            image_file.seek(0)
            report.raw_image.save('raw.jpg', image_file, save=False)
            report.annotated_image.save('annotated.jpg', get_content_file(annotated_img, 'annotated.jpg'), save=False)
            report.mask_image.save('mask.jpg', get_content_file(visual_mask_img, 'mask.jpg'), save=False)
            
            report.save()

            # --- Alert Logic ---
            self.check_for_alerts(report)

            # Broadcast report to WebSockets
            try:
                channel_layer = get_channel_layer()
                if channel_layer is not None:
                    async_to_sync(channel_layer.group_send)(
                        "analytics",
                        {
                            "type": "analytics_update",
                            "message": WasteReportSerializer(report).data
                        }
                    )
            except Exception as broadcast_err:
                print(f"DEBUG ERROR: Report Broadcast failed: {broadcast_err}")

            return Response({
                'message': 'Report successfully ingested.',
                'report_id': report.id,
                'density_index': report.density_index,
                'total_objects': report.total_objects
            }, status=status.HTTP_201_CREATED)

        except Exception as e:
            logger.exception("Inference ingestion failed")
            return Response(
                {'error': f'Ingestion failed: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    def check_for_alerts(self, report):
        """Analyzes recent data for severe or persistent waste."""
        # 1. Severe Intensity (>= 80%)
        if report.density_index >= 80:
            alert = TrashAlert.objects.create(
                location=report.location,
                alert_type='SEVERE',
                message=f"CRITICAL: Severe waste intensification ({report.density_index}%) detected at {report.location}!",
                latest_report=report
            )
            self.broadcast_alert(alert)
            return # Don't process other alerts for this report if severe

        # 2. General Report (>= 40%) and Persistence
        if report.density_index >= 40:
            recent_reports = WasteReport.objects.filter(location=report.location).order_by('-timestamp')[:2]
            
            alert_type = 'REPORT'
            msg = f"High density waste ({report.density_index}%) detected at {report.location}."
            
            if len(recent_reports) >= 2:
                prev_report = recent_reports[1]
                if prev_report.density_index >= 40:
                    alert_type = 'PERSISTENT'
                    trend = "increased" if report.density_index > prev_report.density_index else "remained high"
                    msg = f"PERSISTENT WASTE: Density {trend} to {report.density_index}% at {report.location}. Second consecutive snapshot above threshold."

            alert = TrashAlert.objects.create(
                location=report.location,
                alert_type=alert_type,
                message=msg,
                latest_report=report
            )
            self.broadcast_alert(alert)

    def broadcast_alert(self, alert):
        """Broadcasts a TrashAlert via WebSockets."""
        try:
            channel_layer = get_channel_layer()
            if channel_layer is not None:
                async_to_sync(channel_layer.group_send)(
                    "analytics",
                    {
                        "type": "trash_alert",
                        "message": TrashAlertSerializer(alert).data
                    }
                )
        except Exception as err:
            print(f"DEBUG ERROR: Alert Broadcast failed: {err}")

class ReportListView(ListAPIView):
    """
    GET /api/inference/reports/
    Returns a list of all historical waste reports.
    """
    queryset = WasteReport.objects.all()
    serializer_class = WasteReportSerializer

class AlertListView(ListAPIView):
    """
    GET /api/inference/alerts/
    Returns a list of all waste alerts.
    """
    queryset = TrashAlert.objects.all()
    serializer_class = TrashAlertSerializer

class GenerateAIReportView(APIView):
    """
    POST /api/inference/alerts/<id>/analyze/
    Generates an AI summary for a specific alert.
    """
    def post(self, request, pk):
        try:
            alert = TrashAlert.objects.get(pk=pk)
            report = alert.latest_report
            
            # Gather context for AI
            location = alert.location or "Unknown"
            intensity = report.density_index
            count = report.total_objects
            
            # Simple trend detection
            prev_reports = WasteReport.objects.filter(location=location, timestamp__lt=report.timestamp).order_by('-timestamp')[:1]
            trend_info = "New detection"
            if prev_reports:
                prev = prev_reports[0]
                diff = intensity - prev.density_index
                trend_info = f"Increased by {diff:.1f}%" if diff > 0 else f"Decreased by {abs(diff):.1f}%"

            prompt = (
                f"Analyze this waste detection at {location}. "
                f"Intensity: {intensity}%, Objects: {count}, Trend: {trend_info}. "
                "Provide a professional 2-sentence summary and a short recommendation."
            )

            # AI Request
            ai_messages = [
                {"role": "system", "content": "You are a professional environmental waste analyst."},
                {"role": "user", "content": prompt}
            ]
            
            data = json.dumps({
                "model": "ai-chat",
                "messages": ai_messages
            }).encode("utf-8")
            
            req = urllib.request.Request(AI_URL, data=data)
            req.add_header("Content-Type", "application/json")
            req.add_header("Authorization", f"Bearer {AI_API_KEY}")
            
            with urllib.request.urlopen(req) as response:
                res_body = response.read().decode("utf-8")
                res_json = json.loads(res_body)
                ai_text = res_json['choices'][0]['message']['content']
                
            alert.ai_analysis = ai_text
            alert.save()
            
            return Response(TrashAlertSerializer(alert).data)

        except TrashAlert.DoesNotExist:
            return Response({'error': 'Alert not found'}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            logger.exception("AI Generation failed")
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

class TestBroadcastView(APIView):
    """
    GET /api/inference/test-broadcast/
    Manually triggers a WebSocket broadcast for testing.
    """
    def get(self, request, *args, **kwargs):
        channel_layer = get_channel_layer()
        test_data = {
            'id': 999,
            'location': 'TEST-SIGNAL',
            'density_index': 0.0,
            'total_objects': 0,
            'timestamp': '2026-05-05T00:00:00Z',
            'annotated_image': '/media/placeholder.jpg',
            'mask_image': '/media/placeholder.jpg'
        }
        async_to_sync(channel_layer.group_send)(
            "analytics",
            {
                "type": "analytics_update",
                "message": test_data
            }
        )
        return Response({'status': 'Test broadcast sent'})
