#!/usr/bin/env bash
set -euo pipefail

DB_PASS="${DB_PASSWORD:-123}"

mkdir -p /data/mysql /data/chromadb /var/run/mysqld
chown -R mysql:mysql /data/mysql /var/run/mysqld

if [ ! -d /data/mysql/mysql ]; then
  echo "[lms-entrypoint] Initializing MySQL data directory in /data/mysql..."
  mysqld --initialize-insecure --user=mysql --datadir=/data/mysql

  echo "[lms-entrypoint] Bootstrapping adaptive_learning_db & root credentials..."
  mysqld --user=mysql --datadir=/data/mysql --skip-networking --socket=/var/run/mysqld/mysqld.sock &
  MYSQL_PID=$!

  for i in $(seq 1 30); do
    if mysqladmin --socket=/var/run/mysqld/mysqld.sock ping --silent; then
      break
    fi
    sleep 1
  done

  mysql --socket=/var/run/mysqld/mysqld.sock <<-EOSQL
    ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';
    CREATE USER IF NOT EXISTS 'root'@'127.0.0.1' IDENTIFIED WITH mysql_native_password BY '${DB_PASS}';
    GRANT ALL PRIVILEGES ON *.* TO 'root'@'127.0.0.1' WITH GRANT OPTION;
    CREATE DATABASE IF NOT EXISTS adaptive_learning_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    FLUSH PRIVILEGES;
EOSQL

  mysqladmin --socket=/var/run/mysqld/mysqld.sock -uroot -p"${DB_PASS}" shutdown
  wait "$MYSQL_PID" || true
  echo "[lms-entrypoint] MySQL initialization complete."
fi

exec /usr/bin/supervisord -c /etc/supervisor/supervisord.conf
