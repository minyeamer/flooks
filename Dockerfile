FROM node:22-alpine AS web
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci --ignore-scripts
COPY frontend/ .
RUN npm run build

FROM golang:1.26-alpine AS api
WORKDIR /src
COPY backend/go.* ./
RUN go mod download
COPY backend/ .
COPY examples/config/ /examples/config/
RUN go test ./... && CGO_ENABLED=0 go build -o /server .

FROM alpine:3.23
WORKDIR /app
COPY --from=api /server .
COPY --from=web /src/dist ./dist
CMD ["./server"]
