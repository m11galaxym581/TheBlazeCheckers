FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx \
    git \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

RUN git config --global url."https://github.com/".insteadOf "ssh://git@github.com/" \
    && git config --global url."https://github.com/".insteadOf "git+ssh://git@github.com/"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p /var/www/empty /run/nginx /var/log/nginx \
    && sed -i 's/\r$//' /app/docker/entrypoint.sh /app/docker/nginx.conf.template \
    && chmod +x /app/docker/entrypoint.sh

EXPOSE 10000

CMD ["/app/docker/entrypoint.sh"]
