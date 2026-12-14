FROM node:22-bookworm-slim

# Google Chrome — OpenWA calling needs a full media stack; Debian Chromium often lacks codecs.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    ffmpeg \
    zstd \
    wget \
    gnupg \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libx11-xcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    xdg-utils \
  && wget -q -O /tmp/google-chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
  && apt-get install -y --no-install-recommends /tmp/google-chrome.deb \
  && rm -f /tmp/google-chrome.deb \
  && google-chrome-stable --version \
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
ENV CHROME_PATH=/usr/bin/google-chrome-stable
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable

RUN mkdir -p /data
EXPOSE 8787
CMD ["node", "--experimental-strip-types", "src/main.ts"]
