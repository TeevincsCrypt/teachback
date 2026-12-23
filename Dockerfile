FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY demo-clips ./demo-clips
ENV NODE_ENV=production DATA_DIR=/data
CMD ["node", "src/server.js"]
