#!/usr/bin/env bash
set -euo pipefail

echo "[reload-backend] Đang compile lại be-learning trong container lms-dev..."
docker exec lms-dev bash -c "cd /workspace/be-learning && mvn package -DskipTests -B && cp target/adaptive-learning-0.1.0.jar /app/be-learning/dev-app.jar"
docker exec lms-dev supervisorctl restart be-learning
echo "[reload-backend] Đã khởi động lại be-learning thành công!"
