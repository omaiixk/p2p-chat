/* @module ui/sheet @deps - */

/* 底部抽屉外壳。设置 / 连接状态 / 群公告共用这一份：把手、下拽手势、
   遮罩关闭、开合、安全区、滚动归零、以及顶部几何（把手高度、标题间距）。

   为什么单独一个文件：这是全项目第一个拆出去的模块，用来验证"按 UI 切模块"
   的接线成本。它被 3 个业务模块依赖（SHEETS 被引用约 10 处），而自身对外
   只要求 $ 和 fitSafe，都还在宿主页面里。

   deps 的语义是"必须比我先执行的模块"，不是"我用了谁的符号"。因为拼接后
   共享同一个作用域，符号来源不需要也不该声明。一开始写成 deps core/dom 去
   描述 $ 的来源，构建直接报"找不到模块"——这条边界想清楚了，后面拆别的
   模块才不会一路错下去。

   本模块 deps 为空：顶层 var SHEETS = {...} 虽然立即求值，但只调 sheetOf()
   （函数提升）和 DOM（script 在 body 末尾，早已解析完）。 */

/* ================= 底部抽屉外壳（组件） =================
   设置 / 连接状态 / 群公告共用这一份：把手、下拽手势、遮罩关闭、开合、安全区、滚动归零。
   之前是三份——设置一份、公告一份、连接状态干脆没有，每加一个弹窗就复制一遍，
   改手感要改三处还总漏。现在只改这里。
   用法：SHEETS.net.open() / .close() / .isOpen()；关闭按钮写 data-close 即可，不必再绑事件。 */
function sheetOf(id) {
  var modal = document.getElementById(id);
  if (!modal) return null;
  var sh = modal.querySelector('.sheet');
  var api = {
    el: modal, sheet: sh,
    isOpen: function () { return modal.classList.contains('on'); },
    open: function () {
      reset();
      modal.classList.add('on');
      fitSafe();
      var sb = sh.querySelector('.set-body');
      if (sb) sb.scrollTop = 0;   /* 显示之后再归零：display:none 时设了不生效 */
    },
    close: function () {
      reset();
      modal.classList.remove('on');
      /* 关闭后钩子：扫码弹窗要在这里丢掉 canvas 位图，不能由外壳替它决定 */
      if (typeof api.onClose === 'function') api.onClose();
    }
  };
  function reset() {
    sh.style.transition = ''; sh.style.animation = '';
    sh.style.transform = ''; sh.style.opacity = '';
  }
  /* 把手由外壳统一补，页面里不用各写一遍 <div class="set-grab"> */
  var grab = sh.querySelector('.set-grab');
  if (!grab) {
    grab = document.createElement('div');
    grab.className = 'set-grab';
    grab.innerHTML = '<i></i>';
    sh.insertBefore(grab, sh.firstChild);
  }
  var hd = sh.querySelector('.set-hd') || sh.querySelector('h3');
  var py = 0, dy = 0, drag = false;
  function inTop(e) {
    return e.target === grab || grab.contains(e.target)
        || (hd && (e.target === hd || hd.contains(e.target)))
        || e.target === sh;
  }
  sh.addEventListener('pointerdown', function (e) {
    if (!inTop(e)) return;
    drag = true; py = e.clientY; dy = 0;
    sh.style.transition = 'none'; sh.style.animation = 'none';
    try { grab.setPointerCapture(e.pointerId); } catch (_) {}
  });
  sh.addEventListener('pointermove', function (e) {
    if (!drag) return;
    dy = Math.max(0, e.clientY - py);       /* 只往下跟手，往上不动 */
    if (dy > 0) {
      sh.style.transform = 'translateY(' + dy + 'px)';
      sh.style.opacity = String(Math.max(.55, 1 - dy / 500));
    }
  });
  function done() {
    if (!drag) return;
    drag = false;
    if (dy > 84) api.close(); else reset();
    dy = 0;
  }
  sh.addEventListener('pointerup', done);
  sh.addEventListener('pointercancel', done);
  modal.addEventListener('click', function (e) { if (e.target === modal) api.close(); });
  Array.prototype.forEach.call(modal.querySelectorAll('[data-close]'), function (b) {
    b.onclick = function () { api.close(); };
  });
  return api;
}
/* 自动发现所有底部抽屉，而不是手工列举。
   上一版就是手工列了三个，第四个扫码弹窗（modalQR）被漏在外面，还留着一份
   自己的拖拽实现——"记得注册"是人的责任，人会忘，所以改成扫 DOM。
   key 取 id 去掉 modal 前缀后全小写：modalSet→set、modalQR→qr。
   想排除某个弹窗就给它加 data-no-sheet。 */
var SHEETS = {};
Array.prototype.forEach.call(document.querySelectorAll('.modal'), function (m) {
  if (!m.id || m.hasAttribute('data-no-sheet')) return;
  SHEETS[m.id.replace(/^modal/, '').toLowerCase()] = sheetOf(m.id);
});
