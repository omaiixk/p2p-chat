#!/usr/bin/env bash
# 一键推送到 GitHub 并开启 Pages
# 用法：
#   GITHUB_TOKEN=ghp_xxx ./push.sh 你的用户名/p2p-chat
# 说明：token 需要 repo 权限（fine-grained 勾选 Administration: Read and write 才能开 Pages）

set -euo pipefail

REPO="${1:-}"
TOKEN="${GITHUB_TOKEN:-}"

if [[ -z "$REPO" || -z "$TOKEN" ]]; then
  echo "用法: GITHUB_TOKEN=ghp_xxx ./push.sh 用户名/仓库名"
  exit 1
fi

OWNER="${REPO%%/*}"
NAME="${REPO##*/}"
API="https://api.github.com"
H_AUTH="Authorization: Bearer $TOKEN"
H_ACC="Accept: application/vnd.github+json"
H_VER="X-GitHub-Api-Version: 2022-11-28"

echo "==> 1/5 检查仓库 $REPO"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "$H_AUTH" -H "$H_ACC" "$API/repos/$REPO")
if [[ "$CODE" == "404" ]]; then
  echo "    仓库不存在，创建中…"
  curl -s -X POST -H "$H_AUTH" -H "$H_ACC" -H "$H_VER" "$API/user/repos" \
    -d "{\"name\":\"$NAME\",\"private\":false,\"auto_init\":false}" >/dev/null
  sleep 2
elif [[ "$CODE" == "200" ]]; then
  echo "    仓库已存在，直接推送"
else
  echo "    鉴权失败（HTTP $CODE），检查 token 权限"
  exit 1
fi

echo "==> 2/5 构建发布产物（剥掉测试钩子）"
command -v node >/dev/null || { echo "    需要 node 才能构建"; exit 1; }
node build.js
if grep -qE "__p2p|__guard|DEV_TOOLS" index.html; then
  echo "    index.html 里仍有测试钩子，停止推送"
  exit 1
fi
if [[ -e index.dev.html || -d _probe ]]; then
  echo "    注意：工作区有 index.dev.html / _probe，已在 .gitignore 里，不会被推上去"
fi

echo "==> 3/5 推送代码"
git remote remove origin 2>/dev/null || true
git remote add origin "https://x-access-token:${TOKEN}@github.com/${REPO}.git"
git branch -M main
git push -u origin main --force

echo "==> 4/5 开启 GitHub Pages"
PCODE=$(curl -s -o /tmp/pages.json -w "%{http_code}" -X POST \
  -H "$H_AUTH" -H "$H_ACC" -H "$H_VER" "$API/repos/$REPO/pages" \
  -d '{"source":{"branch":"main","path":"/"}}')
if [[ "$PCODE" == "201" || "$PCODE" == "409" ]]; then
  echo "    Pages 已配置"
else
  echo "    Pages 自动配置失败（HTTP $PCODE），请在仓库 Settings → Pages 手动选 main / root"
  cat /tmp/pages.json 2>/dev/null | head -5
fi

echo "==> 5/5 完成"
echo "    Pages 地址（首次生效约需 1 分钟）:"
echo "    https://${OWNER}.github.io/${NAME}/"
