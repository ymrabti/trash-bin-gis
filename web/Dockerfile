# syntax=docker/dockerfile:1
FROM node:20-alpine
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json ./
RUN --mount=type=secret,id=npm_ca,target=/run/secrets/npm_ca,required=false \
    if [ -f /run/secrets/npm_ca ]; then \
        npm install --no-audit --no-fund --cafile=/run/secrets/npm_ca; \
    else \
        npm install --no-audit --no-fund; \
    fi
COPY . .
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]
