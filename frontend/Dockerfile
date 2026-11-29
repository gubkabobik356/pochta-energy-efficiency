FROM node:20-alpine

ENV NODE_OPTIONS="--dns-result-order=ipv4first"

WORKDIR /app

COPY package.json ./
RUN yarn install --network-concurrency 4 --network-timeout 30000

COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev"]
