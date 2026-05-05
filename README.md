# Trash Intensification — YOLO Inference Web App

A full-stack React and Django application for running YOLO object detection on images.

## Prerequisites
- Python 3.x
- Node.js & npm

## Running the Backend (Django)
Open a terminal, navigate to the `TrashIntensification` folder, and run:

```bash
# 1. Activate the virtual environment
source venv/bin/activate

# 2. Navigate to the backend directory
cd backend

# 3. Start the Django development server
python manage.py runserver
```
The backend will run on `http://127.0.0.1:8000/`.

## Running the Frontend (React + Vite)
Open a **new** terminal, navigate to the `TrashIntensification` folder, and run:

```bash
# 1. Navigate to the frontend directory
cd frontend

# 2. Start the Vite development server
npm run dev
```
The frontend will run on `http://localhost:5173/`. Open this URL in your browser to use the application.
