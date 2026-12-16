/* @module ui/composer @deps - */

/* ================= 输入行 + 附件托盘（组件） =================
   群聊和私聊共用这一份"行为"，但各自保留外壳 DOM：群聊的 .cin 里还有回复条和
   粘贴条，私聊没有，硬统一结构会把视口/键盘那套好不容易稳下来的 CSS 一起推翻。

   统一的是复制粘贴最容易分叉的四件事：
     1. 自动高度（之前群聊 148、私聊 110）
     2. 发送按钮亮暗（之前私聊压根没有 off 态，空输入也亮着）
     3. 托盘开合 + "开托盘要收起键盘"
     4. 托盘项从一张表渲染、点击按 id 分发（之前群聊是表，私聊是五段写死的 HTML）

   挂出来的实例同时登记到 COMPOSERS，切语言时统一重画托盘——
   之前 ATTACH_ACTS 的文案在定义时就 TR() 固化了，切到英文托盘还是中文。

   用法：
     var cx = mountComposer({
       input, send, plus, tray,            // 四个元素
       acts: [{id, label, icon}],          // label 存中文原文，渲染时才 TR()
       attr: 'data-act', actClass: 'tray-item',
       trayMode: 'hidden' | 'class',       // 群聊用 hidden 属性，私聊用 .on 类
       maxHeight: 148,
       blurOnOpen: true,
       hasContent: function(){...},        // 决定发送键亮不亮
       holdWhen: function(){...},          // 重连态：键变"等待"样式
       onSync, onTray, afterTray, onInput, onAct
     });
     cx.autosize(); cx.syncSend(); cx.trayOpen(false); cx.trayToggle(); */

/* 实例登记表。注意这里不能直接 var COMPOSERS = []：本模块被拼在源码的 @app 处，
   而宿主里 mountComposer 的调用点更靠前，那时这一行赋值还没跑到，数组会是 undefined。
   所以声明留在顶层（var 提升），初始化推迟到第一次 mount。 */
var COMPOSERS;

function composerTrayPaint(cx) {
  var spec = cx.spec, attr = cx.attr;
  /* 渲染目标是"格子的容器"，不是托盘本身：托盘外面那层还要留着管开合和安全区，
     里面那层 .tray-grid 才是 grid 布局的落点。写错地方，五个格子会挤成一坨。 */
  var box = spec.trayBox || spec.tray;
  if (!box || !spec.acts || !spec.acts.length) return;
  box.innerHTML = spec.acts.map(function (a) {
    /* 群聊和私聊的格子长得一样：图标装进圆角方块，文字在下面。
       两边共用 .tray-item / .box 这一套样式，不再各写一份。 */
    return '<button type="button" class="tray-item" data-dyn ' + attr + '="' + esc(a.id) + '">' +
      '<span class="box">' + ic(a.icon) + '</span>' +
      '<span>' + esc(TR(a.label)) + '</span></button>';
  }).join('');
}

function composerRelabel() {
  if (!COMPOSERS) return;
  for (var i = 0; i < COMPOSERS.length; i++) composerTrayPaint(COMPOSERS[i]);
}

function mountComposer(spec) {
  var ta = spec.input;
  var send = spec.send || null;
  var plus = spec.plus || null;
  var tray = spec.tray || null;
  var maxH = spec.maxHeight || 148;
  var attr = spec.attr || 'data-act';

  var cx = { spec: spec, attr: attr, input: ta, send: send, tray: tray, open: false };

  cx.autosize = function () {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, maxH) + 'px';
  };

  cx.syncSend = function () {
    if (!send) return;
    var has = !!(spec.hasContent && spec.hasContent());
    send.classList.toggle('off', !has);
    if (spec.holdWhen) send.classList.toggle('hold', !!spec.holdWhen());
    if (spec.onSync) spec.onSync(has);
  };

  cx.trayOpen = function (on) {
    if (!tray) return;
    cx.open = !!on;
    if (spec.trayMode === 'hidden') tray.hidden = !cx.open;
    else tray.classList.toggle('on', cx.open);
    if (spec.onTray) spec.onTray(cx.open);
    if (cx.open && spec.blurOnOpen) ta.blur();
    if (spec.afterTray) spec.afterTray(cx.open);
  };
  cx.trayToggle = function () { cx.trayOpen(!cx.open); };

  if (tray && spec.acts && spec.acts.length) {
    composerTrayPaint(cx);
    tray.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[' + attr + ']') : null;
      if (!b) return;
      if (spec.onAct) spec.onAct(b.getAttribute(attr), b);
    });
  }

  if (plus) plus.onclick = function (e) { e.stopPropagation(); cx.trayToggle(); };

  ta.addEventListener('input', function () {
    cx.autosize(); cx.syncSend();
    if (spec.onInput) spec.onInput();
  });
  ta.addEventListener('focus', function () { if (spec.closeOnFocus !== false) cx.trayOpen(false); });

  if (!COMPOSERS) COMPOSERS = [];
  COMPOSERS.push(cx);
  return cx;
}