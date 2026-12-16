#!/usr/bin/env node
/*
 * 单文件应用的构建脚本。
 *
 *   node build.js            → index.html      发布产物，零测试钩子（默认）
 *   node build.js --dev      → index.dev.html  开发产物，带钩子、关掉调试探测
 *   node build.js --probe    → _probe/index.html  线上 E2E 用，同上但不进 git
 *
 * 源码是 index.src.html，里面只有两个占位注释：@devtools / @devguard。
 * 发布构建把它们替换成空，源码里本来就没有钩子代码，产物自然也搜不到。
 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'index.src.html');

const DEVTOOLS = `var DEV_TOOLS = /^(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1\\])$/.test(location.hostname)
  || location.protocol === 'file:'
  || /[?&]devtools=1/.test(location.search);
if (DEV_TOOLS) {
  try {
    window.__p2p = S;            /* 内部状态：房间、连接、拓扑、消息 */
    Object.defineProperty(window, '__dm', { get: function () { return DM; } });  /* 私聊通道：getter 取值，避免注入早于 DM 赋值 */
    Object.defineProperty(window, '__call', { get: function () { return CALL; } });
    window.__callTo = function (uid) { dmOpen(uid); callBindRoom(); callStart(); };
    window.__callAnswer = function () { callBindRoom(); callAccept(); };
    window.__callHang = function () { callEnd('', true); };
    window.__probe = function () { return { ready: true, href: location.href }; };
    window.__turn = { read: turnRead, servers: turnServers, probe: netProbe };   /* TURN 设置项：E2E 要能读到落盘后的样子 */
    window.__t = { push: pushVideoTo,
      enq: enqueue, src: srcOf, serve: serveSrc, want: wantVoice, srcs: S.srcs, inc: S.incoming,
      active: S.activeSrc, score: scoreOffer, served: noteServed,
      swap: function (fid) { var it = S.incoming.get(fid); if (it) askOther(fid, it); return !!it; },
      swapCnt: S.swapCnt, swapCool: S.swapCool, black: S.srcBlack, offers: S.offers };
  } catch (e) {}
}`;

const DEVGUARD = `if (DEV_TOOLS) { try { window.__guard = guardApply; } catch (e) {} return; }
  /* 上面这一行短路了整个 debugger 探测：带调试器跑自动化时，
     debugger 语句会真的停住页面，E2E 必然超时。dev 构建不启用它。 */`;

function strip(html, tag) {
  return html.replace(new RegExp('\\/\\* @' + tag + ' [^*]*\\*\\/'), '');
}

function build(mode) {
  let html = fs.readFileSync(SRC, 'utf8');
  if (!/@devtools/.test(html) || !/@devguard/.test(html)) {
    throw new Error('index.src.html 里的注入点被改坏了，找不到 @devtools / @devguard');
  }

  if (mode === 'prod') {
    html = strip(html, 'devtools');
    html = strip(html, 'devguard');
  } else {
    html = html.replace(/\/\* @devtools [^*]*\*\//, DEVTOOLS);
    html = html.replace(/\/\* @devguard [^*]*\*\//, DEVGUARD);
  }

  /* 发布产物必须干净：任何一处漏了都直接失败，不靠人眼看 */
  if (mode === 'prod') {
    const banned = ['__p2p', '__guard', 'DEV_TOOLS', 'devtools=1', '@devtools', '@devguard'];
    const hit = banned.filter((k) => html.includes(k));
    if (hit.length) throw new Error('发布产物里残留了测试钩子：' + hit.join(', '));
  }

  if (mode !== 'prod') {
    /* 只给 dev 用：给发送链路加一个可控延迟，好在本地回环上复现"源很慢"。
       生产构建不经过这里，产物里不会出现这段。 */
    const anchor = `chain = chain.then(function () {
          if (killed()) return;`;
    if (html.includes(anchor)) {
      html = html.replace(anchor, `chain = chain.then(function () {
          if (!window.__slowMs) return;
          return new Promise(function (r) { setTimeout(r, window.__slowMs); });
        });
        chain = chain.then(function () {
          if (killed()) return;`);
    }
  }

  if (mode === 'probe') {
    html = html.replace('<head>', '<head>\n<meta name="robots" content="noindex,nofollow">');
  }
  return html;
}

const mode = process.argv.includes('--dev') ? 'dev'
  : process.argv.includes('--probe') ? 'probe'
  : 'prod';

const html = build(mode);
const out = mode === 'dev' ? path.join(ROOT, 'index.dev.html')
  : mode === 'probe' ? (fs.mkdirSync(path.join(ROOT, '_probe'), { recursive: true }), path.join(ROOT, '_probe', 'index.html'))
  : path.join(ROOT, 'index.html');

fs.writeFileSync(out, html);
const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`[build:${mode}] ${path.relative(ROOT, out)}  ${kb} KB`);

if (mode === 'dev') {
  console.log('  打开 http://localhost:8101/index.dev.html  钩子常开');
  console.log('  或任意源上 ?devtools=1 打开钩子');
  console.log('  这个文件已进 .gitignore，别提交');
}
if (mode === 'probe') {
  console.log('  线上 E2E：把 _probe/ 整个目录传上去，用 https://…/…/_probe/?devtools=1');
  console.log('  带钩子、带 noindex，测完立刻删掉，别留在线上');
}
