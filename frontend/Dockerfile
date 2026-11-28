FROM node:20-alpine

ENV NODE_OPTIONS="--dns-result-order=ipv4first"

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund --loglevel=info

COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev"]
