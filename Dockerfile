# --- build stage: compile the workbench with Vite -------------------------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build:web

# --- serve stage: static files behind nginx -------------------------------
FROM nginx:alpine AS serve
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist-web /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
