FROM node:22.23.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY public ./public
COPY shared ./shared
COPY server ./server
COPY fixtures ./fixtures
COPY scripts ./scripts
RUN mkdir -p /app/runtime/data /app/runtime/media && chown -R node:node /app
USER node
ENV NODE_ENV=production PORT=8788 BASE_PATH=/RunItBack/
EXPOSE 8788
CMD ["node","server/index.mjs"]
