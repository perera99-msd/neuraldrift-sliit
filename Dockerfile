# ============================================================================
# Stage 1: Build Next.js 15 Static Frontend (`project/web/out/`)
# ============================================================================
FROM node:20-alpine AS web-builder

WORKDIR /web
COPY project/web/package.json project/web/package-lock.json* ./
RUN npm ci

COPY project/web/ ./
RUN npm run build

# ============================================================================
# Stage 2: Production FastAPI + LangGraph Multi-Agent Runtime
# ============================================================================
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

COPY project/requirements.txt ./project/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r project/requirements.txt

COPY project/ ./project/
COPY docs/ ./docs/
COPY README.md .env.example ./
COPY --from=web-builder /web/out ./project/web/out

RUN mkdir -p /app/logs

EXPOSE 8000

CMD ["sh", "-c", "python project/main.py --seed --serve --host 0.0.0.0 --port ${PORT:-8000}"]
