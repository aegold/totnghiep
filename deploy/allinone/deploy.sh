#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ROOT_DIR}/deploy/allinone/.env.docker"

if [ ! -f "$ENV_FILE" ]; then
  cp "${ROOT_DIR}/deploy/allinone/.env.example" "$ENV_FILE"
  echo "[deploy] Đã tạo ${ENV_FILE} từ .env.example. Hãy điền OPENROUTER_API_KEY nếu cần dùng AI."
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

HOST_PORT="${HOST_PORT:-18080}"

echo "[deploy] Đang build image totnghiep-lms:latest (1 container duy nhất)..."
docker build --target runtime -f "${ROOT_DIR}/Dockerfile.allinone" -t totnghiep-lms:latest "$ROOT_DIR"

docker rm -f lms-allinone lms-dev >/dev/null 2>&1 || true

echo "[deploy] Khởi động container lms-allinone trên cổng ${HOST_PORT}..."
docker run -d \
  --name lms-allinone \
  --restart unless-stopped \
  --memory=4g \
  -p "${HOST_PORT}:80" \
  --env-file "$ENV_FILE" \
  -v lms_allinone_data:/data \
  totnghiep-lms:latest

echo "[deploy] Hoàn tất! Truy cập: http://localhost:${HOST_PORT}"
echo "[deploy] Xem log: docker logs -f lms-allinone"
