#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${ROOT_DIR}/deploy/allinone/.env.docker"

if [ ! -f "$ENV_FILE" ]; then
  cp "${ROOT_DIR}/deploy/allinone/.env.example" "$ENV_FILE"
  echo "[dev] Đã tạo ${ENV_FILE} từ .env.example."
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

HOST_PORT="${HOST_PORT:-18080}"

echo "[dev] Đang build dev image totnghiep-lms:dev (có sẵn Maven, Node 20, Hot-Reload)..."
docker build -f "${ROOT_DIR}/Dockerfile.allinone" --target dev -t totnghiep-lms:dev "$ROOT_DIR"

docker rm -f lms-allinone lms-dev >/dev/null 2>&1 || true

GIT_MOUNTS=()
[ -f "${HOME}/.gitconfig" ] && GIT_MOUNTS+=(-v "${HOME}/.gitconfig:/root/.gitconfig:ro")
[ -d "${HOME}/.ssh" ] && GIT_MOUNTS+=(-v "${HOME}/.ssh:/root/.ssh:ro")

echo "[dev] Khởi động container lms-dev (bind-mount ${ROOT_DIR} -> /workspace) trên cổng ${HOST_PORT}..."
docker run -d \
  --name lms-dev \
  --restart unless-stopped \
  --memory=4g \
  -p "${HOST_PORT}:80" \
  --env-file "$ENV_FILE" \
  -v "${ROOT_DIR}:/workspace" \
  -v lms_allinone_data:/data \
  -v lms_m2_cache:/root/.m2 \
  "${GIT_MOUNTS[@]}" \
  totnghiep-lms:dev

echo "[dev] Hoàn tất! Truy cập: http://localhost:${HOST_PORT}"
echo "[dev] Sửa fe-learning & ai-learning tự hot-reload. Sửa be-learning chạy: ./deploy/allinone/reload-backend.sh"
