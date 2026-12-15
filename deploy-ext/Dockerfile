FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

ENV VITE_DATA_MODE=remote \
    VITE_USE_MOCK_DATA=false

COPY . .
RUN npm run build:render

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    NODE_OPTIONS=--max-old-space-size=2048

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY api ./api
COPY src ./src
COPY --from=builder /app/dist-excel ./dist-excel

USER node
EXPOSE 3000

CMD ["node", "server/renderServer.js"]