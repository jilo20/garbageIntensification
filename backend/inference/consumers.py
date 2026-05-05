import json
from channels.generic.websocket import AsyncWebsocketConsumer

class AnalyticsConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.group_name = "analytics"
        print(f"DEBUG: WebSocket connected to group {self.group_name}")

        # Join room group
        await self.channel_layer.group_add(
            self.group_name,
            self.channel_name
        )

        await self.accept()

    async def disconnect(self, close_code):
        # Leave room group
        await self.channel_layer.group_discard(
            self.group_name,
            self.channel_name
        )

    # Receive message from room group
    async def analytics_update(self, event):
        message = event['message']
        print(f"DEBUG: Sending update to WebSocket: {message.get('id')}")

        # Send message to WebSocket
        await self.send(text_data=json.dumps({
            'message': message
        }))
