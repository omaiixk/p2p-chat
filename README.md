# P2P 闪聊

基于 PeerJS / WebRTC 的纯静态 P2P 聊天室，可直接部署到 GitHub Pages。

## 特性

- 文本、图片、视频、语音消息
- **消息撤回**：2 分钟内可撤回自己的任意消息，长按（移动端）/ 右键（桌面）触发；发送方会暂存未送达的撤回指令，对方重新连上时自动补发；撤回后保留一条灰色提示，不静默消失
- **闪照**：阅后即焚，查看倒计时结束或关闭即销毁，接收端与发送端同时删除，P2P 无服务器副本
- 图片自动压缩（长边 1600，WebP/JPEG，约 200–500KB）
- 分块传输 + DataChannel 背压控制（12KB/块，1MB 高水位）
- 闪照叠加 canvas 水印（昵称 + peerId 尾号 + 时间），截图可追溯
- 切后台自动遮罩，防无意识泄露
- 移动端适配：安全区、动态视口高度（iOS 键盘）、16px 输入字号防缩放、长按菜单抑制

## 目录

```
index.html            单页应用
vendor/peerjs.min.js  PeerJS 1.5.4（已内置，不依赖 CDN）
.nojekyll             关闭 GitHub Pages 的 Jekyll 处理
```

## 本地运行

```bash
python3 -m http.server 8080
# 打开 http://localhost:8080
```

> 必须通过 http(s) 访问，`file://` 下无法使用摄像头/麦克风。

## 部署到 GitHub Pages

1. 在 GitHub 新建仓库（如 `p2p-chat`），不要勾选初始化 README
2. 本地推送：

```bash
git remote add origin https://github.com/<你的用户名>/p2p-chat.git
git branch -M main
git push -u origin main
```

3. 仓库 **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**
4. 等待约 1 分钟，访问 `https://<你的用户名>.github.io/p2p-chat/`

## 房间机制

房间号 6 位数字 → 信令层 peerId 映射为 `p2pcn-<房间号>`：

- **创建者**注册这个 ID，成为星型拓扑的 hub，负责转发
- **加入者**随机分配 ID，连接 hub
- 房间存活期间 ID 被占用；房主关闭页面后 ID 释放

## 已知限制

| 限制 | 说明 |
|---|---|
| 信令服务器 | 默认用 PeerJS 公有云 `0.peerjs.com`，国内可能不可达。设置里可换成自建 |
| 无 TURN | 对称 NAT / 部分 4G 下打洞会失败。需要 TURN 时在「网络设置」里填 `turn:host:port 用户 密码` |
| 单文件 20MB | 跨 NAT 传输速度 200KB/s–2MB/s，再大会让用户以为卡死 |
| 星型拓扑 | 房主关闭即房间结束；房主上行带宽 = 所有消息总和 |
| 无历史消息 | 纯前端无存储，刷新即丢 |
| 反截图 | 浏览器无法阻止系统级截图，只能做倒计时销毁 + 水印追溯 + 切后台遮罩 |

## 网络设置

页面内 ⚙ 可配置，存在 localStorage：

- **PeerServer**：`host` 留空则用公有云；自建填 `host` / `port` / `path` / `key`
- **ICE 服务器**：每行一个
  - `stun:stun.qq.com:3478`
  - `turn:turn.example.com:3478 用户名 密码`

自建 PeerServer（可选）：

```bash
npx peerjs --port 9000 --path /myapp
```

然后设置里填 `host=你的域名`、`port=9000`、`path=/myapp`。

## 安全说明

媒体流与 DataChannel 全部走 DTLS-SRTP 加密，服务器只做信令，看不到聊天内容。
但 P2P 意味着**对端拿得到你的 IP**，且对端始终可以截屏录屏。闪照是"约定 + 即时销毁"，不是密码学意义上的防复制。

请勿用于违法违规内容的传播。
