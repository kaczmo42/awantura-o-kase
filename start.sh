#!/bin/sh
APP=/home/kaczmo/awantura
NODE=/home/kaczmo/opt/node-v16.20.2-linux-arm64/bin/node
PIDF=$APP/server.pid
LOG=$APP/server.log
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then exit 0; fi
cd "$APP" || exit 1
PORT=8080 /sbin/start-stop-daemon --start --background --make-pidfile --pidfile "$PIDF" --chdir "$APP" --startas /bin/sh -- -c "exec $NODE $APP/server.js >> $LOG 2>&1"
