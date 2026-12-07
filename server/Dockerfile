FROM golang:1.24-alpine AS builder

WORKDIR /src
RUN apk add --no-cache ca-certificates
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/wanderstep-server ./cmd/server

FROM alpine:3.20

WORKDIR /app
RUN apk add --no-cache ca-certificates tzdata wget
COPY --from=builder /out/wanderstep-server /app/wanderstep-server
COPY public ./public
RUN mkdir -p /app/data

ENV PORT=3001
ENV DATA_DIR=/app/data
ENV PUBLIC_DIR=/app/public
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["/app/wanderstep-server"]
