from django.db import models

class WasteReport(models.Model):
    source_device = models.CharField(max_length=255, blank=True, null=True, help_text="Identifier for the phone sending the data")
    location = models.CharField(max_length=255, blank=True, null=True, help_text="Descriptive location string")
    timestamp = models.DateTimeField(auto_now_add=True)
    density_index = models.FloatField(help_text="Calculated Intensification %")
    total_objects = models.IntegerField(help_text="Number of items found")
    
    raw_image = models.ImageField(upload_to='reports/raw/%Y/%m/%d/')
    annotated_image = models.ImageField(upload_to='reports/annotated/%Y/%m/%d/')
    mask_image = models.ImageField(upload_to='reports/mask/%Y/%m/%d/')

    class Meta:
        ordering = ['-timestamp']

    def __str__(self):
        return f"Report {self.id} - {self.timestamp.strftime('%Y-%m-%d %H:%M:%S')} ({self.density_index}%)"

class TrashAlert(models.Model):
    ALERT_TYPES = (
        ('REPORT', 'High Density Report'),
        ('PERSISTENT', 'Persistent Waste'),
        ('SEVERE', 'Severe Intensity'),
    )
    
    location = models.CharField(max_length=255)
    alert_type = models.CharField(max_length=20, choices=ALERT_TYPES)
    message = models.TextField()
    ai_analysis = models.TextField(blank=True, null=True, help_text="AI generated summary of the situation")
    timestamp = models.DateTimeField(auto_now_add=True)
    latest_report = models.ForeignKey(WasteReport, on_delete=models.CASCADE, related_name='alerts')

    class Meta:
        ordering = ['-timestamp']

    def __str__(self):
        return f"[{self.alert_type}] {self.location} - {self.timestamp}"
