#!/bin/bash
# usage: run.sh <project_dir> <port> [label]
PROJECT_DIR="$1"; PORT="${2:-3100}"; LABEL="${3:-run}"
# make sure MariaDB is up (sandbox does not keep background processes between commands)
if ! mariadb -uroot -e 'select 1' >/dev/null 2>&1; then
  mkdir -p /run/mysqld && chown mysql:mysql /run/mysqld
  (nohup mysqld_safe --user=mysql >/tmp/mysqld.log 2>&1 &)
  for i in $(seq 1 40); do mariadb -uroot -e 'select 1' >/dev/null 2>&1 && break; sleep 1; done
fi
mariadb -uroot -e "CREATE USER IF NOT EXISTS 'solar_user'@'localhost' IDENTIFIED BY 'testpass123'; CREATE USER IF NOT EXISTS 'solar_user'@'127.0.0.1' IDENTIFIED BY 'testpass123';"
UPLOADS="/tmp/uploads_${LABEL}"
LOG="/tmp/server_${LABEL}.log"
rm -rf "$UPLOADS"; mkdir -p "$UPLOADS"
mariadb -uroot -e "DROP DATABASE IF EXISTS solar_inspection;" && mariadb -uroot < "$PROJECT_DIR/schema.sql"
mariadb -uroot -e "GRANT ALL ON solar_inspection.* TO 'solar_user'@'localhost'; GRANT ALL ON solar_inspection.* TO 'solar_user'@'127.0.0.1'; FLUSH PRIVILEGES;"
cd "$PROJECT_DIR"
env -i PATH="$PATH" HOME="$HOME" PORT="$PORT" JWT_SECRET="test-secret-test-secret-test-secret-123456" \
  DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=solar_user DB_PASSWORD=testpass123 DB_NAME=solar_inspection \
  UPLOAD_DIR="$UPLOADS" $EXTRA_ENV node server.js >"$LOG" 2>&1 &
SERVER_PID=$!
for i in $(seq 1 40); do curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 0.5; done
PROJECT_DIR="$PROJECT_DIR" BASE_URL="http://127.0.0.1:$PORT" UPLOAD_DIR="$UPLOADS" node "$PROJECT_DIR/tests/smoke.js"
STATUS=$?
kill $SERVER_PID 2>/dev/null; wait $SERVER_PID 2>/dev/null
echo "--- server log (errors only) ---"; grep -iE "error|cannot|ENOENT|warning" "$LOG" | sort | uniq -c | sort -rn | head -8
exit $STATUS
