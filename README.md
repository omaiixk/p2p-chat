# P2P 闪聊

基于 PeerJS / WebRTC 的纯静态 P2P 聊天室，可直接部署到 GitHub Pages。

## 特性

- 文本、图片、视频、语音消息
- **群分享**：右上角分享按钮生成邀请链接（`…/p2p-chat/#r=482913`），手机走系统分享面板，桌面自动复制；旁边的链环按钮永远只做复制（不弹系统面板）；对方点开有记住昵称的会直接连上，没昵称的只需填个名字点一次「进入房间」。链接里只有 6 位房间号，房间号换掉旧链接自然失效，房主不在线时对方会看到明确提示
- **群公告**：房主写一段说明（≤300 字）并可附一张图（二维码、群规截图等），钉在主界面顶部；新进来的人一握上手就能收到并看到，不依赖历史消息。选图后前端自动压到长边 560px、体积约 10–60KB 的 WebP，跟公告一起单帧下发，点缩略图可全屏看大图。公告（含图）只存在房主这一端，换房号沿用本机上次内容，可随时改、随时清空并推给在线的人
- **刷新续房**：进过房间后刷新/重开页面会自动回到刚才那个房间（房主恢复建房、访客自动重连），记住 12 小时；房间已经不在时自动退回首页并说明原因，点「离开」则主动忘掉这个房间
- **消息撤回**：2 分钟内可撤回自己的任意消息，长按气泡（移动端）/ 右键（桌面）在气泡旁弹出菜单，不使用底部抽屉；发送方会暂存未送达的撤回指令，对方重新连上时自动补发；撤回后保留一条灰色提示，不静默消失
- **多图成组**：相册一次可多选（最多 9 张），自动拼成一张格子消息：2 张左右并排、3 张左大右二、4 张田字、5–9 张三列网格；每格独立进度、点格看大图，整组算一条消息（一起撤回、一起释放内存）。多选不走裁剪打码，单张仍进编辑器
- **闪照**：阅后即焚，查看倒计时结束或关闭即销毁，接收端与发送端同时删除，P2P 无服务器副本
- **发送前图片编辑**：选完图先在编辑器里裁剪 / 打马赛克，再进发送队列；闪照同样可以先打码。裁剪拖四角或在框内拖出新选区，马赛克按笔刷涂抹（细/中/粗），支持撤销、整图重来，ESC 可退出
- 图片自动压缩（长边 1600，WebP/JPEG，约 200–500KB）
- 分块传输 + DataChannel 背压控制（12KB/块，1MB 高水位）
- 闪照叠加 canvas 水印（昵称 + peerId 尾号 + 时间），截图可追溯
- 切后台自动遮罩，防无意识泄露
- 手机端双平台适配（详见下节），可「添加到主屏幕」当 App 用

## 目录

```
index.html              单页应用
vendor/peerjs.min.js    PeerJS 1.5.4（已内置，不依赖 CDN）
manifest.webmanifest    安卓可安装配置
icon-192/512.png        普通图标
icon-maskable-512.png   安卓自适应图标（安全区内留白）
icon-180.png            iOS 主屏图标
.nojekyll               关闭 GitHub Pages 的 Jekyll 处理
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

## 手机端适配

同一份代码，运行时用 UA 打上 `html.ios` / `html.android` 类，再分别走不同分支。

**两个平台共通**

- 页面被固定成不可滚动的画布（`html,body{position:fixed}`），键盘只改 `--vh`（= `visualViewport.height`），**不做 offsetTop 位移补偿**：浏览器没有可滚区域就不会把输入框顶出屏幕
- 视口用 `visualViewport` 实时同步：高度写进 `--vh`，纵向偏移写进 `--vvt`，键盘弹出/收起、地址栏伸缩都不再顶飞输入框
- 四个方向的安全区变量（`--sat/sab/sal/sar`）铺满 header、列表、输入栏、弹层、闪照层，刘海屏与横屏左右黑边都不压内容
- 关掉双击缩放与 300ms 点击延迟（`touch-action:manipulation`），输入框保持 16px 防 iOS 自动放大
- 系统右键菜单、长按菜单、文本选中、图片拖拽全部拦掉，长按交互完全自定义
- 长按 430ms 触发气泡菜单（复制 / 撤回），菜单贴着被按的气泡显示，空间不够自动翻到下方
- 点消息区收起键盘，新消息入场带轻微上浮动效
- 输入框回车即发送（`isComposing` 兜住中文候选词确认），换行用 Shift+Enter
- 附件面板拆成「拍照 / 录像 / 相册选图 / 相册选视频 / 闪照」，`capture` 属性只对当次生效，用完立刻摘掉

**iOS 专项**

- `-webkit-touch-callout:none` 关掉长按系统菜单；`format-detection` 关掉电话号码自动识别
- `apple-mobile-web-app-*` + `black-translucent`：加到主屏后全屏运行，状态栏内容延伸到顶部安全区
- 视频加 `playsinline` / `webkit-playsinline`，不再被强制丢进全屏播放器
- 音频录制优先 `audio/mp4`（AAC），iOS 与安卓都能直接解码
- iOS 17+ 设 `navigator.audioSession.type = 'playback'`，静音键拨下也能听到语音
- 键盘动画约 300ms，`focusin/focusout` 后延迟 340ms 再校正视口

**安卓专项**

- `manifest.webmanifest` + maskable 图标，Chrome「添加到主屏幕」后以独立窗口运行，没有地址栏
- 关键动作（发送、长按、录音开始/结束、收到消息）调用 `navigator.vibrate` 做震动反馈
- `interactive-widget=resizes-content`，键盘弹出时布局视口一起缩，不用等 JS 校正
- 视频补 `x5-playsinline` / `x5-video-player-type=h5`，微信、QQ 内置浏览器不劫持全屏
- 窄屏（≤375px）与横屏矮屏（≤520px）各有一套字号、头像、按钮尺寸的微调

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
