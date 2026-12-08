#!/usr/bin/env bash
# 体检国内 GitHub 加速镜像，并按实测成功率重排 domesticMirrors。
#
# 判定标准（够用就好，不做完整下载）：
#   - feed：能取到本次版本、版本号正确
#   - 安装包：能取到 4MB 分片（HTTP 206/200 且有数据）就算通过
# 两项全部并发跑，最后按「总成功率 → 吞吐量」排序。
#
# 用法：
#   scripts/check-mirrors.sh                只体检并打印排序
#   scripts/check-mirrors.sh --write        按结果重排源码列表
#   scripts/check-mirrors.sh --extra https://example.com/   追加候选镜像
#   scripts/check-mirrors.sh --drop-dead    --write 时剔除完全不可用的镜像
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GO_FILE="${QKA_GO_FILE:-$ROOT/internal/selfupdate/service.go}"

REPO="sljdxde/quota-keepalive-app"
VERSION=""
FEED_RUNS=6
RANGE_RUNS=4
RANGE_BYTES=4194304
JOBS=8
FEED_TIMEOUT=10
RANGE_TIMEOUT=30
WRITE=0
DROP_DEAD=0
EXTRAS=()

usage() {
  sed -n '2,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

die() {
  echo "check-mirrors: $*" >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --write) WRITE=1 ;;
    --drop-dead) DROP_DEAD=1 ;;
    --version) [[ -n "${2:-}" ]] || die "--version 缺少值"; VERSION="$2"; shift ;;
    --repo) [[ -n "${2:-}" ]] || die "--repo 缺少值"; REPO="$2"; shift ;;
    --feed-runs) [[ -n "${2:-}" ]] || die "--feed-runs 缺少值"; FEED_RUNS="$2"; shift ;;
    --range-runs) [[ -n "${2:-}" ]] || die "--range-runs 缺少值"; RANGE_RUNS="$2"; shift ;;
    --range-bytes) [[ -n "${2:-}" ]] || die "--range-bytes 缺少值"; RANGE_BYTES="$2"; shift ;;
    --jobs) [[ -n "${2:-}" ]] || die "--jobs 缺少值"; JOBS="$2"; shift ;;
    --extra) [[ -n "${2:-}" ]] || die "--extra 缺少值"; EXTRAS+=("$2"); shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "未知参数：$1（用 --help 查看用法）" ;;
  esac
  shift
done

[[ -f "$GO_FILE" ]] || die "找不到 $GO_FILE"

for name in FEED_RUNS RANGE_RUNS RANGE_BYTES JOBS; do
  value="${!name}"
  [[ "$value" =~ ^[0-9]+$ && "$value" -gt 0 ]] || die "$name 必须是正整数，实际 $value"
done

if [[ -z "$VERSION" ]]; then
  [[ -f "$ROOT/VERSION" ]] || die "缺少 --version，且仓库根没有 VERSION 文件"
  VERSION="$(head -n1 "$ROOT/VERSION" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
fi
VERSION="${VERSION#v}"
[[ -n "$VERSION" ]] || die "版本号为空"

domestic_value="$(sed -n 's/^[[:space:]]*DomesticMirror[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$GO_FILE" | head -n1)"
[[ -n "$domestic_value" ]] || die "在 $GO_FILE 里找不到 DomesticMirror 常量"

read_current_prefixes() {
  awk '
    /^var domesticMirrors = \[\]string\{/ { inblock = 1; next }
    inblock && /^\}/ { exit }
    inblock {
      line = $0
      sub(/^[ \t]+/, "", line)
      sub(/,[ \t]*$/, "", line)
      if (line ~ /^"/) {
        gsub(/^"|"$/, "", line)
        print line
      } else if (line == "DomesticMirror") {
        print "__DOMESTIC__"
      }
    }
  ' "$GO_FILE"
}

prefixes=()
seen=" "
add_prefix() {
  local entry="$1"
  entry="$(printf '%s' "$entry" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
  [[ -n "$entry" ]] || return 0
  # 探测时直接拼接完整 GitHub 地址，缺结尾斜杠会拼成 https://hosthttps://...
  [[ "$entry" == */ ]] || entry="$entry/"
  [[ "$seen" == *" $entry "* ]] && return 0
  seen="$seen$entry "
  prefixes+=("$entry")
}

while IFS= read -r entry; do
  [[ -n "$entry" ]] || continue
  [[ "$entry" == "__DOMESTIC__" ]] && entry="$domestic_value"
  add_prefix "$entry"
done < <(read_current_prefixes)

for extra in "${EXTRAS[@]+"${EXTRAS[@]}"}"; do
  add_prefix "$extra"
done

[[ ${#prefixes[@]} -gt 0 ]] || die "镜像列表为空"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/qka-mirrors.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
RESULT_DIR="$TMP/results"
mkdir -p "$RESULT_DIR"

FEED_URL="https://github.com/$REPO/releases/download/v$VERSION/feed.json"
BIN_URL="https://github.com/$REPO/releases/download/v$VERSION/QKA-$VERSION-windows-amd64.exe"

echo "==> 版本 ${VERSION}，仓库 ${REPO}"
echo "==> feed ${FEED_RUNS} 次 / 分片 ${RANGE_RUNS} 次（$((RANGE_BYTES / 1024 / 1024))MB）/ 并发 ${JOBS}"

export FEED_URL BIN_URL VERSION RESULT_DIR FEED_RUNS RANGE_RUNS RANGE_BYTES
export FEED_TIMEOUT RANGE_TIMEOUT TMP

cat > "$TMP/probe.sh" <<'PROBE'
#!/usr/bin/env bash
set -u

prefix="$1"
slug="$(printf '%s' "$prefix" | cksum | awk '{print $1}')"

feed_ok=0
feed_n=0
for i in $(seq 1 "$FEED_RUNS"); do
  feed_n=$((feed_n + 1))
  body="$TMP/feed-$slug-$i.json"
  if curl -sS -L --compressed --max-time "$FEED_TIMEOUT" -o "$body" \
      "${prefix}${FEED_URL}" >/dev/null 2>&1 &&
      grep -q "\"version\": *\"$VERSION\"" "$body" 2>/dev/null; then
    feed_ok=$((feed_ok + 1))
  fi
done

range_ok=0
range_n=0
speeds=()
for i in $(seq 1 "$RANGE_RUNS"); do
  range_n=$((range_n + 1))
  read -r code size t < <(curl -sS -L --max-time "$RANGE_TIMEOUT" \
    -r "0-$((RANGE_BYTES - 1))" -o /dev/null \
    -w '%{http_code} %{size_download} %{time_total}' "${prefix}${BIN_URL}" 2>/dev/null || echo '000 0 0')
  # 206 是正常分片；200 说明代理忽略 Range 回了整包，只要有数据同样算可用。
  if [[ ( "$code" == "206" || "$code" == "200" ) && "${size:-0}" -gt 0 ]]; then
    range_ok=$((range_ok + 1))
    speeds+=("$(awk -v s="$size" -v t="$t" 'BEGIN { if (t > 0) printf "%.0f", s / t; else print 0 }')")
  fi
done

median=0
if [[ ${#speeds[@]} -gt 0 ]]; then
  median="$(printf '%s\n' "${speeds[@]}" | sort -n | awk '{ a[NR] = $1 } END { print a[int((NR + 1) / 2)] }')"
fi

printf '%s|%d|%d|%d|%d|%s\n' \
  "$prefix" "$feed_ok" "$feed_n" "$range_ok" "$range_n" "$median" > "$RESULT_DIR/$slug"
PROBE

printf '%s\n' "${prefixes[@]}" | xargs -P "$JOBS" -n1 bash "$TMP/probe.sh"

combined="$TMP/combined.txt"
cat "$RESULT_DIR"/* > "$combined"
[[ -s "$combined" ]] || die "没有任何探测结果"

reachable_total="$(awk -F'|' '{ total += $2 + $4 } END { print total + 0 }' "$combined")"
if [[ "$reachable_total" -eq 0 ]]; then
  echo "!! 所有镜像都不可达；可能是版本号、网络或仓库配置有误。" >&2
  echo "!! 为避免写坏列表，已中止。" >&2
  exit 1
fi

# 排序：总成功率优先，其次吞吐量。
ranked="$TMP/ranked.txt"
awk -F'|' '
  {
    ok = $2 + $4
    n = $3 + $5
    rate = (n > 0) ? ok / n : 0
    printf "%.4f|%s|%s|%d/%d|%d/%d|%d\n", rate, $6, $1, $2, $3, $4, $5, ok
  }
' "$combined" | sort -t'|' -k1,1nr -k2,2nr > "$ranked"

echo
printf '%-4s %-34s %-10s %-10s %-12s %s\n' "#" "镜像" "feed" "分片" "成功率" "吞吐"
rank=0
ordered=()
while IFS='|' read -r rate speed prefix feed_ratio range_ratio _; do
  rank=$((rank + 1))
  mbps="$(awk -v s="$speed" 'BEGIN { printf "%.1f MB/s", s / 1048576 }')"
  printf '%-4s %-34s %-10s %-10s %-12s %s\n' \
    "$rank" "$prefix" "$feed_ratio" "$range_ratio" "$rate" "$mbps"
  ordered+=("$prefix")
done < "$ranked"

if [[ "$WRITE" != "1" ]]; then
  echo
  echo "==> 只读模式。加 --write 可把上面的顺序写回 ${GO_FILE}"
  exit 0
fi

entries="$TMP/entries.txt"
: > "$entries"
for prefix in "${ordered[@]}"; do
  if [[ "$DROP_DEAD" == "1" ]]; then
    reachable="$(awk -F'|' -v p="$prefix" '$3 == p { print $6; exit }' "$ranked")"
    [[ "${reachable:-0}" -gt 0 ]] || continue
  fi
  if [[ "$prefix" == "$domestic_value" ]]; then
    printf '\tDomesticMirror,\n' >> "$entries"
  else
    printf '\t"%s",\n' "$prefix" >> "$entries"
  fi
done

awk -v entries_file="$entries" '
  /^var domesticMirrors = \[\]string\{/ {
    print
    while ((getline line < entries_file) > 0) print line
    close(entries_file)
    skip = 1
    next
  }
  skip && /^\}/ { skip = 0; print; next }
  skip { next }
  { print }
' "$GO_FILE" > "$TMP/service.go"

mv "$TMP/service.go" "$GO_FILE"

# 注释里的体检记录同步更新，避免列表变了、说明还停在旧日期。
stamp="$(date -u +%Y-%m-%d)"
awk -v line="// 最近一次体检：${stamp}，版本 ${VERSION}，feed + 4MB 分片探测。" '
  /^\/\/ 最近一次体检：/ { print line; next }
  { print }
' "$GO_FILE" > "$TMP/service-stamped.go"
mv "$TMP/service-stamped.go" "$GO_FILE"

command -v gofmt >/dev/null 2>&1 && gofmt -w "$GO_FILE"

written="$(wc -l < "$entries" | tr -d ' ')"
echo
echo "==> 已写回 ${GO_FILE}（${written} 个镜像）"
