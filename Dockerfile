# Etapa 1: compila el frontend React + TypeScript.
# (Debian/glibc: los binarios nativos de Vite y TypeScript 7 están en el lockfile para linux-x64-gnu)
FROM node:22-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Etapa 2: backend FastAPI que sirve la API y el frontend compilado.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SUDCORP_DB_PATH=/datos/sudcorp.db \
    SUDCORP_FRONTEND_DIST=/app/frontend/dist \
    SUDCORP_DATOS_EJEMPLO=/app/data
WORKDIR /app/backend
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY data /app/data
COPY --from=frontend /frontend/dist /app/frontend/dist
# Usuario sin privilegios; /datos es el volumen donde vive el archivo SQLite.
RUN useradd --create-home sudcorp && mkdir -p /datos && chown sudcorp:sudcorp /datos
USER sudcorp
VOLUME ["/datos"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/salud', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
