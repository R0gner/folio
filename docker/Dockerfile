# syntax=docker/dockerfile:1

# -----------------------------------------------------------------------------
# Stage 1: Build Frontend (React + Vite -> static dist/)
# -----------------------------------------------------------------------------
# Build stages run on the build host's platform: their output (static files,
# JARs) is architecture-independent, so multi-arch builds need no emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS frontend-builder

WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# -----------------------------------------------------------------------------
# Stage 2: Build Backend (Gradle + pinned Portfolio Performance Core JARs)
# -----------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM eclipse-temurin:21-jdk-alpine AS backend-builder

WORKDIR /backend

# Copy Gradle wrapper & build definitions first for layer caching
COPY backend/gradlew backend/settings.gradle.kts backend/build.gradle.kts backend/gradle.properties ./
COPY backend/gradle ./gradle
RUN chmod +x gradlew

# Cached layer (changes only with the build files): PP-Core JARs (download, SHA-256
# verify, extract, strip signatures) plus every Maven dependency, in one Gradle run.
# Maven Central answers 429 when several CI builds resolve at once: retry with backoff.
RUN for wait in 0 20 40; do sleep $wait; ./gradlew --no-daemon resolveDependencies && break; \
      [ $wait = 40 ] && exit 1; done; rm -rf build/pp-cache

# Copy backend source and assemble installDist (bin/folio-backend + lib/*.jar)
COPY backend/src ./src
RUN ./gradlew --no-daemon installDist -x test -PskipErrorProne

# -----------------------------------------------------------------------------
# Stage 3: Minimal Non-Root Runtime Image (linux/amd64 + linux/arm64)
# -----------------------------------------------------------------------------
FROM eclipse-temurin:21-jre-alpine AS runtime

LABEL org.opencontainers.image.title="Folio" \
      org.opencontainers.image.description="Hosted Portfolio Performance — self-hosted web app and REST API" \
      org.opencontainers.image.licenses="Apache-2.0 AND EPL-1.0" \
      org.opencontainers.image.source="https://github.com/R0gner/folio"

RUN addgroup -g 1000 -S folio \
    && adduser -u 1000 -S -G folio -h /app folio \
    && mkdir -p /app/static /app/licenses /data \
    && chown -R folio:folio /app /data

WORKDIR /app

COPY --from=backend-builder --chown=folio:folio /backend/build/install/folio-backend /app
COPY --from=frontend-builder --chown=folio:folio /frontend/dist /app/static
COPY --chown=folio:folio LICENSE THIRD_PARTY_NOTICES.md /app/licenses/

ENV FOLIO_DATA_DIR=/data \
    FOLIO_PORT=8080 \
    FOLIO_STATIC_DIR=/app/static \
    JAVA_OPTS="-XX:MaxRAMPercentage=75.0"

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD wget -qO- http://127.0.0.1:${FOLIO_PORT}/api/v1/health >/dev/null 2>&1 || exit 1

USER folio

ENTRYPOINT ["/app/bin/folio-backend"]
