# Mafia Game - Full Stack Production Image
# Builds both frontend and backend, serves everything from Express

# Stage 1: Build Client (React)
FROM node:20-alpine AS client-builder

WORKDIR /client

COPY client/package*.json ./

RUN npm install --include=dev --no-audit --no-fund && npm cache clean --force

COPY client/ .

# Remove test files
RUN rm -rf src/__tests__ src/**/*.test.* src/**/*.spec.*

RUN npm run build

# Stage 2: Build Server (Node.js)
FROM node:20-alpine AS server-builder

WORKDIR /server

COPY server/package*.json ./

RUN npm install --include=dev --no-audit --no-fund && npm cache clean --force

COPY server/ .

# Remove test files
RUN rm -rf src/__tests__ src/**/*.test.* src/**/*.spec.*

RUN npm run build

# Stage 3: Production Image
FROM node:20-alpine

RUN apk add --no-cache curl

WORKDIR /app

# Create necessary directories
RUN mkdir -p logs public

# Copy server built files
COPY --from=server-builder /server/dist ./dist
COPY --from=server-builder /server/node_modules ./node_modules
COPY --from=server-builder /server/package.json ./

# Copy client built files to public directory
COPY --from=client-builder /client/dist ./public

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3001}/api/health" || exit 1

# Non-root user for security
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001
RUN chown nodejs:nodejs logs
USER nodejs

ENV NODE_ENV=production PORT=3001
EXPOSE 3001

CMD ["node", "dist/index.js"]
