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

/* ================= 源码模块拼接 =================
 * src/ 下每个 .js 用文件头的 @module / @deps 声明身份和依赖，构建时按拓扑序
 * 拼成一段，替换掉 index.src.html 里的 /* @app *\/ 占位。
 *
 * 关键取舍：拼出来的代码仍然处在同一个 <script> 作用域里，不包 IIFE、不改名、
 * 不压缩。这样业务调用点一行都不用动，产物行为和拆分前逐行等价——代价是没有
 * 真正的模块隔离，靠命名前缀和 @deps 声明来维持秩序。
 *
 * 为什么不引 esbuild：这个项目到现在是零依赖（没有 package.json），
 * 一个 37 万字符、不需要 tree shaking、也不压缩的产物，不值得为此引入构建链。
 */
function collectModules() {
  const dir = path.join(ROOT, 'src');
  if (!fs.existsSync(dir)) return new Map();

  const mods = new Map();
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) { walk(p); continue; }
      if (!f.endsWith('.js')) continue;

      const code = fs.readFileSync(p, 'utf8');
      const rel = path.relative(ROOT, p);
      /* 只认文件头第一条声明，且整条写在一行：@module 名字 [@deps a,b,-]
         放开到全文匹配会把正文里提到的 @deps 也当成声明（真的踩过）。 */
      const m = /^\s*\/\*\s*@module\s+([\w/-]+)(?:\s+@deps\s+([^*\n]*))?\*\//.exec(code);
      if (!m) throw new Error(`${rel} 缺少 @module 声明（须在文件最开头，单行）`);
      const name = m[1];
      if (mods.has(name)) throw new Error(`模块重名：${name}（${rel} 与 ${mods.get(name).file}）`);

      /* deps 只允许模块名字符，写成 "-" 表示无依赖 */
      const deps = (m[2] || '').split(',').map((x) => x.trim())
        .filter((x) => x && x !== '-' && /^[\w/-]+$/.test(x));
      mods.set(name, { code, deps, file: rel });
    }
  })(dir);

  return mods;
}

function assembleSrc() {
  const mods = collectModules();
  if (!mods.size) return '';

  /* 入口是 boot；boot 不存在时按字母序全量拼接，至少不会漏模块 */
  const entry = mods.has('boot') ? 'boot' : [...mods.keys()].sort()[0];
  const out = [];
  const seen = new Set();
  const stack = new Set();

  /* 写成具名函数表达式再持有引用：直接 (function emit(){...})(entry) 的话
     emit 只在自身内部可见，后面补扫未引用模块时拿不到（踩过）。 */
  const emit = function emit(name) {
    if (seen.has(name)) return;
    if (stack.has(name)) throw new Error('模块循环依赖：' + [...stack, name].join(' → '));
    const m = mods.get(name);
    if (!m) throw new Error(`找不到被依赖的模块：${name}`);
    stack.add(name);
    m.deps.forEach(emit);
    stack.delete(name);
    seen.add(name);
    out.push(`/* ---- ${name} ---- */\n` + m.code.trim());
  };
  emit(entry);

  /* 没被入口引用到的模块也拼上，避免"写了但没生效"这种最难查的问题 */
  [...mods.keys()].sort().forEach(emit);

  return out.join('\n\n');
}

/* 内联进 <script> 前必须转义闭合标签，否则 JS 里一个 </script 字符串就能把页面截断 */
function safeInline(js) {
  return js.replace(/<\/(script)/gi, '<\\/$1');
}

function build(mode) {
  let html = fs.readFileSync(SRC, 'utf8');
  if (!/@devtools/.test(html) || !/@devguard/.test(html)) {
    throw new Error('index.src.html 里的注入点被改坏了，找不到 @devtools / @devguard');
  }

  /* 先把 src/ 的模块拼回占位处，再走后面的钩子替换 */
  if (!html.includes('/* @app */')) {
    throw new Error('index.src.html 里找不到 /* @app */ 占位');
  }
  html = html.replace('/* @app */', () => safeInline(assembleSrc()));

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
