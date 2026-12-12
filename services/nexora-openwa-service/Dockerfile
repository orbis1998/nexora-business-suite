FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium ffmpeg zstd ca-certificates fonts-liberation \
  && chromium --version \
  && zstd --version \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY services/nexora-openwa-service/package.json services/nexora-openwa-service/package-lock.json ./services/nexora-openwa-service/
COPY packages/nexora-protocol ./packages/nexora-protocol
WORKDIR /app/services/nexora-openwa-service
RUN npm ci --ignore-scripts
COPY services/nexora-openwa-service/src ./src

ENV HOST=0.0.0.0
ENV PORT=8787
ENV OPENWA_IN_DOCKER=true
ENV OPENWA_SESSION_DATA_PATH=/data
ENV CHROME_PATH=/usr/bin/chromium
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN mkdir -p /data
EXPOSE 8787
CMD ["node", "--experimental-strip-types", "src/main.ts"]
