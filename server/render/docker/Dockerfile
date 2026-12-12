# Imatge per a renderitzar els vídeos del hub al servidor TITAN.
# El hub la construeix sola la primera vegada (o quan canvia la versió de Remotion).
FROM node:22-bookworm-slim

# Biblioteques que necessita el Chrome sense finestra de Remotion, i fonts de reserva.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev \
    libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
    fonts-dejavu-core fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ARG REMOTION_VERSION
WORKDIR /app
RUN npm init -y >/dev/null \
 && npm install --omit=dev --no-audit --no-fund "@remotion/renderer@${REMOTION_VERSION}" \
 && node -e "require('@remotion/renderer').ensureBrowser({ chromeMode: 'headless-shell' }).then(() => console.log('Chrome preparat'))" \
 && chmod -R a+rX /app

COPY render.mjs /app/render.mjs
ENV HOME=/tmp
CMD ["node", "/app/render.mjs"]
