#!/usr/bin/env bash
# Validate a version's curated release note and append reproducible release
# metadata: platform artifacts, SHA256 values, feed links and full commit list.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPOSITORY="${QKA_RELEASE_REPOSITORY:-sljdxde/quota-keepalive-app}"

die() {
  echo "release-notes: $*" >&2
  exit 2
}

usage() {
  cat >&2 <<'EOF'
usage:
  scripts/build-release-notes.sh --check VERSION
  scripts/build-release-notes.sh VERSION DIST OUTPUT
EOF
  exit 2
}

normalize_version() {
  local version="${1#v}"
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] \
    || die "version must be a stable numeric version: $1"
  printf '%s' "$version"
}

required_heading() {
  local notes="$1" heading="$2"
  grep -Fqx "$heading" "$notes" || die "missing heading in $(basename "$notes"): $heading"
  awk -v heading="$heading" '
    $0 == heading { inside = 1; next }
    inside && /^## / { exit }
    inside && NF { found = 1 }
    END { exit found ? 0 : 1 }
  ' "$notes" || die "empty section in $(basename "$notes"): $heading"
}

check_notes() {
  local version="$1"
  local notes="$ROOT/release-notes/v$version.md"
  [[ -f "$notes" ]] || die "missing release note: release-notes/v$version.md"
  [[ "$(sed -n '1p' "$notes")" == "# Quota Keepalive $version" ]] \
    || die "release note title must be: # Quota Keepalive $version"
  for heading in \
    "## 更新摘要" \
    "## 主要变更" \
    "## 修复" \
    "## 兼容性与升级提示" \
    "## 验证结果" \
    "## 已知限制"
  do
    required_heading "$notes" "$heading"
  done
  if grep -Eqi 'TODO|TBD|待补充|YYYY-MM-DD|X\.Y\.Z' "$notes"; then
    die "release note still contains placeholder text: release-notes/v$version.md"
  fi
  printf '%s\n' "$notes"
}

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

file_size() {
  if stat -c '%s' "$1" >/dev/null 2>&1; then
    stat -c '%s' "$1"
  else
    stat -f '%z' "$1"
  fi
}

if [[ "${1:-}" == "--check" ]]; then
  [[ $# -eq 2 ]] || usage
  version="$(normalize_version "$2")"
  check_notes "$version" >/dev/null
  echo "release note ready: release-notes/v$version.md"
  exit 0
fi

[[ $# -eq 3 ]] || usage
version="$(normalize_version "$1")"
dist="$2"
output="$3"
notes="$(check_notes "$version")"
[[ -d "$dist" ]] || die "artifact directory does not exist: $dist"

assets=()
add_asset() {
  local platform="$1" path="$2"
  [[ -f "$path" ]] || return 0
  assets+=("$platform|$path")
}

add_asset "macOS arm64" "$dist/dmg/QKA-$version-arm64.dmg"
add_asset "macOS amd64" "$dist/dmg/QKA-$version-amd64.dmg"
add_asset "Windows amd64" "$dist/QKA-$version-windows-amd64.exe"
add_asset "Windows arm64" "$dist/QKA-$version-windows-arm64.exe"
[[ ${#assets[@]} -gt 0 ]] || die "no release artifacts found for $version under $dist"

base_url="${QKA_RELEASE_BASE_URL:-https://github.com/$REPOSITORY/releases/download/v$version}"
tmp="$output.tmp.$$"
mkdir -p "$(dirname "$output")"

{
  cat "$notes"
  printf '\n---\n\n## 发布资产\n\n'
  printf '| 平台 | 安装包 | SHA256 |\n'
  printf '| --- | --- | --- |\n'
  for entry in "${assets[@]}"; do
    platform="${entry%%|*}"
    path="${entry#*|}"
    name="$(basename "$path")"
    hash="$(hash_file "$path")"
    size="$(file_size "$path")"
    printf '| %s | [%s](%s/%s) · %s bytes | `%s` |\n' \
      "$platform" "$name" "$base_url" "$name" "$size" "$hash"
  done

  printf '\n辅助文件：[feed.json](%s/feed.json)、[SHA256SUMS](%s/SHA256SUMS)' \
    "$base_url" "$base_url"
  if [[ -f "$dist/SHA256SUMS-windows-$version.txt" ]]; then
    printf '、[Windows SHA256SUMS](%s/SHA256SUMS-windows-%s.txt)' \
      "$base_url" "$version"
  fi
  printf '\n\n安装包校验示例：\n\n'
  printf '```bash\nsha256sum QKA-%s-<platform>\n```\n' "$version"

  tag="v$version"
  previous="$(git -C "$ROOT" describe --tags --abbrev=0 "$tag^" 2>/dev/null || true)"
  printf '\n## 完整变更\n\n'
  if [[ -n "$previous" ]]; then
    printf '[%s...%s](https://github.com/%s/compare/%s...%s)\n\n' \
      "$previous" "$tag" "$REPOSITORY" "$previous" "$tag"
    git -C "$ROOT" log --no-merges --reverse \
      --pretty=format:'- %s (`%h`)' "$previous..$tag"
    printf '\n'
  else
    printf '无法确定上一个版本标签，提交列表已省略。\n'
  fi

  printf '\n---\n\n'
  printf '发布流程由 GitHub Actions 生成。安装包与 `feed.json` 使用版本固定地址，后续版本发布不会影响本页链接。\n'
} > "$tmp"

mv "$tmp" "$output"
echo "release notes: $output"
