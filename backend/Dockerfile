# Dockerfile
FROM node:20-alpine

WORKDIR /app

# Install every dependency: the TypeScript compiler is a devDependency and is
# needed for the build step below.
COPY package*.json ./
RUN npm ci && npm cache clean --force

COPY . .

# Compile ahead of time rather than running index.ts through ts-node at runtime.
# ts-node loads the type checker into the running container, which exhausted
# Render's 512 MB free tier and crash-looped the service with
# "FATAL ERROR: Ineffective mark-compacts near heap limit - JavaScript heap out
# of memory". Plain node on the emitted JS holds ~85 MB.
RUN npx tsc --outDir dist

RUN chown -R node:node /app
USER node

ENV PORT=5000
ENV NODE_ENV=production

EXPOSE 5000

CMD ["node", "dist/index.js"]
