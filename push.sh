#!/usr/bin/env bash
# 一键发布：构建生产产物 → 校验 → 推送
#
# 用法：
#   ./push.sh                 没有待提交改动时，直接构建并推送
#   ./push.sh "提交说明"       有改动时先提交再推
#
# 认证走 SSH（~/.ssh/p2p_deploy），不需要 token，也不碰任何 API。
# 仓库和 Pages 早已配置好；要新建仓库或改 Pages 设置，请去网页端操作。

set -euo pipefail
cd "$(dirname "$0")"

MSG="${1:-}"
BRANCH="main"
URL="https://omaiixk.github.io/p2p-chat/"

echo "==> 1/3 构建生产产物（剥掉测试钩子）"
command -v node >/dev/null || { echo "    需要 node 才能构建"; exit 1; }
node build.js

if grep -qE "__p2p|__guard|DEV_TOOLS|__slowMs" index.html; then
  echo "    index.html 里仍有测试钩子，停止推送"
  exit 1
fi
if [[ -e index.dev.html || -d _probe ]]; then
  echo "    注意：工作区有 index.dev.html / _probe，已在 .gitignore 里，不会被推上去"
fi

echo "==> 2/3 提交改动"
if [[ -n "$(git status --porcelain)" ]]; then
  if [[ -z "$MSG" ]]; then
    # 只是构建产物变了就自己补一笔，别让人为这个想说明
    OTHER=$(git status --porcelain | grep -v 'index\.html$' | wc -l)
    if [[ "$OTHER" -eq 0 ]]; then
      MSG="build: 更新生产产物"
    else
      echo "    工作区有改动，给一句提交说明：./push.sh \"说明\""
      git status --short
      exit 1
    fi
  fi
  git add -A
  git commit -q -m "$MSG"
  echo "    已提交：$MSG"
else
  echo "    没有待提交改动"
fi

echo "==> 3/3 推送 $BRANCH"
git push origin "HEAD:${BRANCH}"
echo "    ${URL}"
echo "    生效约需 1 分钟，核对线上字节数："
echo "    curl -s ${URL}index.html | wc -c   # 本地 $(wc -c < index.html)"
