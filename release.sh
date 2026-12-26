#!/usr/bin/env bash
# 推送前執行：把所有頁面的資源版本號換成同一個新號碼。
set -euo pipefail
cd "$(dirname "$0")"
version="$(date +%Y%m%d%H%M%S)"
sed -i -E "s/\?v=[0-9]+/?v=${version}/g" ./*.html
printf '%s\n' "$version" > version.txt
