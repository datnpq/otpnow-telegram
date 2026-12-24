FROM node:22-alpine
ENV NODE_ENV=production DATABASE_PATH=/app/data/bot.db
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts/check.js ./scripts/check.js
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
CMD ["node", "--disable-warning=ExperimentalWarning", "src/index.js"]
