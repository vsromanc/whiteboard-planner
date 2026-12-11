FROM node:20-alpine
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY src ./src
COPY web ./web
COPY vite.config.ts ./
COPY tsconfig*.json ./
COPY THIRD_PARTY_LICENSES.txt LICENSE NOTICE ./
COPY docs/demo.gif ./docs/demo.gif

RUN npm run build:cloud && SKISS_INCLUDE_CJK_FONTS=1 npm run build:web && npm prune --omit=dev

ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
EXPOSE 8080

CMD ["node", "dist/cloud/server.mjs"]
