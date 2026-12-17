#!/bin/bash
set -euo pipefail

interval="${1:-5}"
duration="${2:-30}"

if [[ ! $interval =~ ^[1-9][0-9]{0,5}$ || ! $duration =~ ^[1-9][0-9]{0,5}$ ]]; then
  echo "Interval and duration must be positive integer seconds (1-999999)" >&2
  exit 2
fi

if ! command -v footprint >/dev/null 2>&1; then
  echo "footprint is unavailable on this platform" >&2
  exit 1
fi

qka_pid=""
if [ -n "${QKA_PID:-}" ]; then
  qka_pid="$QKA_PID"
  if [[ ! $qka_pid =~ ^[1-9][0-9]*$ ]]; then
    echo "QKA_PID must be a positive process ID" >&2
    exit 2
  fi
else
  for pid in $(ps -axo pid=,comm= | awk '
    {
      comm=$2
      for (i=3; i<=NF; i++) comm=comm " " $i
      if (comm ~ /\/MacOS\/qka$/ || comm ~ /\/qka-darwin-(arm64|amd64)$/) print $1
    }
  '); do
    if [ -n "$qka_pid" ]; then
      echo "Multiple QKA instances found. Select one with QKA_PID" >&2
      exit 2
    fi
    qka_pid="$pid"
  done
fi

if [ -z "$qka_pid" ]; then
  echo "Quota Keepalive is not running (pid not found)" >&2
  exit 2
fi

resource_coalition() {
  launchctl print "pid/$1" 2>/dev/null | awk '
    /resource coalition = \{/ { found=1; next }
    found && $1 == "ID" && $3 ~ /^[0-9]+$/ { print $3; found=0 }
    found && $1 == "}" { found=0 }
  '
}
if ! coalition_id=$(resource_coalition "$qka_pid") || [ -z "$coalition_id" ]; then
  echo "Failed to read the resource coalition for pid $qka_pid" >&2
  exit 2
fi

printf 'timestamp,qka_mib,webkit_mib,bun_mib,total_mib\n'
end_time=$((SECONDS + duration))
while [ "$SECONDS" -lt "$end_time" ]; do
  # WebContent 和 Bun 会按需启动或退出，每个采样点重新确认归属。
  pids=("$qka_pid")
  while IFS= read -r pid; do
    if cid=$(resource_coalition "$pid") && [ "$cid" = "$coalition_id" ]; then
      pids+=("$pid")
    fi
  done < <(ps -axo pid=,comm= | awk '
    /WebKit\.(GPU|WebContent|Networking)(\.|$)|\/bun$/ { print $1 }
  ')
  stats=$(footprint -p "${pids[@]}" --noCategories -f bytes | awk '
    / Footprint:/ {
      name=$1
      for (i=1; i<=NF; i++) {
        if ($i == "Footprint:") { bytes=$(i+1); break }
      }
      if (name == "Summary") next
      if (name == "qka" || name ~ /^qka-darwin-(arm64|amd64)$/) qka += bytes
      else if (name ~ /^com\.apple\.WebKit/) webkit += bytes
      else if (name == "bun") bun += bytes
    }
    END {
      if (!qka) { print "No QKA footprint found" > "/dev/stderr"; exit 1 }
      printf "%.2f,%.2f,%.2f,%.2f", qka/1048576, webkit/1048576, bun/1048576, (qka+webkit+bun)/1048576
    }
  ')
  printf '%s,%s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$stats"
  if (( SECONDS + interval >= end_time )); then break; fi
  sleep "$interval"
done
