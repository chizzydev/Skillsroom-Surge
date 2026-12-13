FROM node:24-alpine AS build
WORKDIR /workspace/api
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY contracts /workspace/packages/contracts
COPY src ./src
RUN npm run build && cp -R src/db/migrations dist/db/migrations

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /workspace/api/dist ./dist
USER node
EXPOSE 8080
CMD ["node","dist/index.js"]
