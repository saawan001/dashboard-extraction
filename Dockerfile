FROM node:24-slim AS frontend
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress tesseract-ocr tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd -m -u 10001 folio && install -d -o folio -g folio /app/data
COPY folio ./folio
COPY --from=frontend /build/web/dist ./web/dist
USER folio
ENV PYTHONUNBUFFERED=1 TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata
CMD ["sh", "-c", "python -m uvicorn folio.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
