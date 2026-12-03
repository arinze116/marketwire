FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server/ ./server/
COPY web/     ./web/

# Persistent log volume
VOLUME ["/app/data"]

ENV MARKETWIRE_LOG=/app/data/log.jsonl
ENV PORT=8787
ENV TELNET_PORT=2323
ENV NODE_ENV=production

EXPOSE 8787
EXPOSE 2323

CMD ["node", "server/index.mjs"]
