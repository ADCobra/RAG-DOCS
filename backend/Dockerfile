FROM node:24-alpine AS build
WORKDIR /app

# The TypeScript compiler is a devDependency, so this stage installs everything.
COPY package*.json ./
RUN npm ci

COPY . .

# Compile ahead of time rather than running index.ts through ts-node at runtime.
# ts-node loads the type checker into the running container, which exhausted
# Render's 512 MB free tier and crash-looped the service with
# "FATAL ERROR: Ineffective mark-compacts near heap limit - JavaScript heap out
# of memory". Plain node on the emitted JS holds ~85 MB.
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/samples ./samples

ENV PORT=5000
ENV NODE_ENV=production

USER node
EXPOSE 5000

CMD ["node", "dist/index.js"]
