# Coach: Build im Container (node:22-alpine), Laufzeit mit node:22 (node:sqlite ist eingebaut).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.server.json tsconfig.web.json vite.config.ts ./
COPY src ./src
COPY web ./web
RUN npm run build && npm prune --omit=dev

# Laufzeit mit Debian (Piper braucht glibc): Sprachausgabe der Ansagen offline, Stimme Thorsten (deutsch).
FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=8094 HOST=0.0.0.0 DATA_DIR=/app/data PIPER_BIN=/opt/piper/bin/piper \
    PIPER_MODEL_DE=/app/voices/de_DE-thorsten-high.onnx
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates curl \
 && python3 -m venv /opt/piper && /opt/piper/bin/pip install --no-cache-dir -q piper-tts \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /app/voices \
 && curl -fsSL -o /app/voices/de_DE-thorsten-high.onnx https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE/thorsten/high/de_DE-thorsten-high.onnx \
 && curl -fsSL -o /app/voices/de_DE-thorsten-high.onnx.json https://huggingface.co/rhasspy/piper-voices/resolve/main/de/de_DE/thorsten/high/de_DE-thorsten-high.onnx.json
# Englische Teststimmen (Einstellungen → Ton → Stimmen testen)
RUN for v in en_US/lessac/medium/en_US-lessac-medium en_US/amy/medium/en_US-amy-medium en_US/ryan/high/en_US-ryan-high en_GB/alan/medium/en_GB-alan-medium; do \
      n=$(basename "$v"); \
      curl -fsSL -o "/app/voices/$n.onnx" "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/$v.onnx" \
      && curl -fsSL -o "/app/voices/$n.onnx.json" "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/$v.onnx.json" || exit 1; \
    done
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
RUN mkdir -p /app/data
EXPOSE 8094
CMD ["node", "dist/server/index.js"]
