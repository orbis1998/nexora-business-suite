FROM node:22-bookworm-slim

WORKDIR /app
COPY services/nexora-ai-engine/package.json services/nexora-ai-engine/package-lock.json ./services/nexora-ai-engine/
WORKDIR /app/services/nexora-ai-engine
RUN npm ci --omit=dev
WORKDIR /app
COPY packages/nexora-protocol ./packages/nexora-protocol
COPY services/nexora-ai-engine/src ./services/nexora-ai-engine/src

ENV HOST=::
ENV PORT=8788
CMD ["node", "--experimental-strip-types", "services/nexora-ai-engine/src/main.ts"]
