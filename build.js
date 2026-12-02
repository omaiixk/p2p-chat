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
    window.__probe = function () { return { ready: true, href: location.href }; };
    /* 状态审计：报出这一层还有哪些字段没回到空态。只在本机构建里存在。 */
    window.__audit = function (tag) {
      var out = {};
      ['conn', 'room', 'page'].forEach(function (st) {
        var dirty = [];
        (S_STAGE[st] || []).forEach(function (k) {
          var d = S_DEF[k], v = S[k];
          if (d === 'Map') { if (v && v.size) dirty.push(k + ':' + v.size); }
          else if (d === 'Set') { if (v && v.size) dirty.push(k + ':' + v.size); }
          else if (d === 'Array') { if (v && v.length) dirty.push(k + ':' + v.length); }
          else if (d && typeof d === 'object') {
            if (v && Object.keys(v).some(function (n) { return v[n]; })) dirty.push(k + ':非零');
          } else if (v !== d && v !== '' && v !== null && v !== undefined && v !== false && v !== 0) {
            dirty.push(k + '=' + v);
          }
        });
        out[st] = dirty;
      });
      console.log('%c[audit ' + tag + ']', 'color:#34d3b0;font-weight:700', JSON.stringify(out));
      return out;
    };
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
