FROM node:20-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ghostscript qpdf \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

EXPOSE 5000
CMD ["node", "index.js"]
