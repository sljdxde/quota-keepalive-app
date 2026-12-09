#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/repo/release-notes" "$TMP/repo/scripts" "$TMP/dist" "$TMP/dist/dmg"
cp "$ROOT/scripts/build-release-notes.sh" "$TMP/repo/scripts/build-release-notes.sh"
chmod +x "$TMP/repo/scripts/build-release-notes.sh"
cat > "$TMP/repo/release-notes/v9.9.9.md" <<'EOF'
# Quota Keepalive 9.9.9

发布日期：2026-12-09

## 更新摘要

测试版本。

## 主要变更

- 测试变更。

## 修复

- 测试修复。

## 兼容性与升级提示

- 测试兼容性。

## 验证结果

- 测试验证。

## 已知限制

- 测试限制。
EOF

printf 'windows-amd64' > "$TMP/dist/QKA-9.9.9-windows-amd64.exe"
printf 'mac-arm64' > "$TMP/dist/dmg/QKA-9.9.9-arm64.dmg"

"$TMP/repo/scripts/build-release-notes.sh" --check 9.9.9 >/dev/null
"$TMP/repo/scripts/build-release-notes.sh" 9.9.9 "$TMP/dist" "$TMP/release.md" >/dev/null
grep -Fq '## 发布资产' "$TMP/release.md"
grep -Fq 'QKA-9.9.9-windows-amd64.exe' "$TMP/release.md"
grep -Fq 'QKA-9.9.9-arm64.dmg' "$TMP/release.md"
grep -Fq 'sha256sum QKA-9.9.9-<platform>' "$TMP/release.md"

printf '\nTODO\n' >> "$TMP/repo/release-notes/v9.9.9.md"
if "$TMP/repo/scripts/build-release-notes.sh" --check 9.9.9 >/dev/null 2>&1; then
  echo "placeholder release note should fail" >&2
  exit 1
fi

echo "release-notes tests passed"
