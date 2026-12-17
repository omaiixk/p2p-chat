/* @module ui/editor @deps - */
/* ================= 图片编辑：裁剪 / 马赛克 ================= */
var ED = {
  on: false, cb: null, cancelCb: null, kind: 'image', batch: '',
  cv: null, ctx: null, tmp: null, tctx: null,
  tool: 'crop', scale: 1, crop: null, drag: null,
  brush: 26, undo: [], drawing: false, lastPt: null
};
var edEl = $('#editor'), edCv = $('#edCanvas'), edStage = $('#edStage'), edCrop = $('#edCrop'),
    edBrushEl = $('#edBrush'), edUndoBtn = $('#edUndo'), edResetBtn = $('#edReset'), edSizes = $('#edSizes'),
    edStrip = $('#edStrip'), edCancelBtn = $('#edCancel');

function edClamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

/* 编辑器分两层：editor 外壳 + 一批图。
   单张调用（公告图、单张选图）走 openEditor，签名不变；
   多张走 openEditorList，底部胶片条点谁编谁，改动在切走那一刻落成 blob。
   没动过的图不重新编码，直接交原文件。 */
var edCancelTxt = '';
function openEditor(file, kind, cb, onCancel, batch) {
  openEditorList([{ file: file }], kind, function (outs) {
    if (outs && outs[0] && cb) cb(outs[0], kind);
  }, onCancel, batch);
}

function openEditorList(items, kind, onDone, onCancel, batch) {
  ED.list = (items || []).map(function (it) {
    return { file: it.file, blob: null, dirty: false, url: '' };
  });
  if (!ED.list.length) return;
  ED.idx = 0;
  ED.doneAll = onDone || null;
  ED.cancelCb = onCancel || null;
  ED.kind = kind || 'image';
  ED.batch = batch || '';
  ED.tool = 'crop';
  edEl.classList.toggle('has-strip', ED.list.length > 1);
  if (ED.list.length > 1) {
    if (!edCancelTxt) edCancelTxt = edCancelBtn.textContent;
    edCancelBtn.textContent = TR('退出');
  } else if (edCancelTxt) {
    edCancelBtn.textContent = edCancelTxt;
  }
  edRenderStrip();
  edBuildThumbs();
  edLoadItem(0);
}

/* 缩略图串行生成：128px 的 jpeg dataURL。
   不能用 URL.createObjectURL(原图)——9 张手机原图同时解码，iOS 会直接杀掉页面。 */
function edBuildThumbs() {
  var i = 0;
  function step() {
    if (!ED.list || i >= ED.list.length) return;
    var it = ED.list[i++];
    loadBitmap(it.file).then(function (src) {
      var w = src.width || src.naturalWidth || 1, h = src.height || src.naturalHeight || 1;
      var sc = Math.min(1, 128 / (Math.max(w, h) || 1));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * sc));
      c.height = Math.max(1, Math.round(h * sc));
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      it.url = c.toDataURL('image/jpeg', 0.6);
      c.width = 1; c.height = 1;
      if (src.close) { try { src.close(); } catch (e) {} }
      edRenderStrip();
      step();
    }).catch(function () { step(); });
  }
  step();
}

function edRenderStrip() {
  var box = edStrip;
  if (!box) return;
  var list = ED.list || [];
  if (list.length <= 1) { box.hidden = true; return; }
  box.hidden = false;
  var sl = box.scrollLeft;
  var html = '';
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    html += '<button type="button" class="ed-th' + (i === ED.idx ? ' on' : '') + (it.dirty ? ' done' : '') +
      '" data-i="' + i + '">' + (it.url ? '<img src="' + it.url + '" alt="">' : '') +
      '<span class="ed-th-n">' + (i + 1) + '</span></button>';
  }
  box.innerHTML = html;
  box.scrollLeft = sl;
  var cur = box.querySelector('.ed-th.on');
  if (cur && cur.scrollIntoView) { try { cur.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {} }
}

/* 切走前落盘：只有真的动过才编码一次 */
function edStash() {
  return new Promise(function (res) {
    if (!ED.list || !ED.on) return res();
    var it = ED.list[ED.idx];
    if (!it) return res();
    /* 只把裁剪框拖小了、还没点应用，也算改过——不然切走就白拖了 */
    var c0 = ED.crop, cv0 = ED.cv;
    var boxed = !!(ED.tool === 'crop' && c0 && cv0 &&
      !(c0.x <= 1 && c0.y <= 1 && c0.w >= cv0.width - 2 && c0.h >= cv0.height - 2));
    if (!ED.dirty && !boxed) return res();
    if (ED.tool === 'crop') edApplyCrop();
    var cv = ED.cv;
    var fin = function (b) { if (b) { it.blob = b; it.dirty = true; } res(); };
    try {
      cv.toBlob(function (b) { if (b) return fin(b); cv.toBlob(fin, 'image/jpeg', 0.92); }, 'image/webp', 0.92);
    } catch (e) { res(); }
  });
}

function edPick(i) {
  if (!ED.list || i === ED.idx || !ED.list[i]) return;
  edStash().then(function () { edLoadItem(i); });
}

function edLoadItem(i) {
  var it = ED.list && ED.list[i];
  if (!it) return;
  ED.idx = i;
  loadBitmap(it.blob || it.file).then(function (src) {
    var sw = src.width || src.naturalWidth || 1, sh = src.height || src.naturalHeight || 1;
    var s = Math.min(1, 1600 / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * s)), h = Math.max(1, Math.round(sh * s));

    if (!ED.cv) { ED.cv = edCv; ED.tmp = document.createElement('canvas'); }
    var cv = ED.cv;
    cv.width = w; cv.height = h;
    ED.ctx = cv.getContext('2d');
    ED.ctx.imageSmoothingQuality = 'high';
    ED.ctx.drawImage(src, 0, 0, w, h);
    ED.tctx = ED.tmp.getContext('2d');
    if (src.close) { try { src.close(); } catch (e) {} }

    ED.undo = [];
    edUndoBtn.disabled = true;
    ED.tool = 'crop';
    ED.drawing = false; ED.drag = null; ED.lastPt = null;
    ED.crop = { x: 0, y: 0, w: w, h: h };
    ED.scale = 1;
    ED.dirty = false;                 /* 新一张，从它自己的基线算干净 */
    edSetToolUI('crop');
    edEl.classList.add('on');
    ED.on = true;
    edLayout();
    requestAnimationFrame(edLayout);
    edRenderStrip();
  }).catch(function (e) {
    toast('读图失败：' + ((e && e.message) || e));
    if ((ED.list || []).length <= 1) {
      var cc = ED.cancelCb;
      edClose(true);
      if (cc) cc();
    }
  });
}

function edSetToolUI(t) {
  var tabs = document.querySelectorAll('.ed-tab');
  for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].dataset.tool === t);
  edCrop.classList.toggle('on', t === 'crop');
  edSizes.style.display = t === 'mosaic' ? 'flex' : 'none';
  var tip = $('#edTip');
  if (tip) {
    tip.style.display = 'block';
    tip.textContent = (t === 'crop' ? TR('拖四角调整 · 框内拖动重选') : '') +
      (ED.batch ? (t === 'crop' ? ' · ' : '') + ED.batch : '');
  }
  edResetBtn.style.display = t === 'crop' ? 'flex' : 'none';
  edBrushEl.style.display = 'none';
  edUndoBtn.disabled = !ED.undo.length;
}

function edLayout() {
  var cv = ED.cv;
  if (!cv || !cv.width || !ED.on) return;
  var sw = (edStage.clientWidth || window.innerWidth) - 28;
  var sh = (edStage.clientHeight || window.innerHeight) - 120;
  var s = Math.min(sw / cv.width, sh / cv.height, 1);
  if (!isFinite(s) || s <= 0) s = 1;
  ED.scale = s;
  edCv.style.width = Math.round(cv.width * s) + 'px';
  edCv.style.height = Math.round(cv.height * s) + 'px';
  edPlaceCrop();
}

function edPlaceCrop() {
  var c = ED.crop;
  if (!c || !ED.cv) return;
  var s = ED.scale || 1;
  edCrop.style.left = Math.round(edCv.offsetLeft + c.x * s) + 'px';
  edCrop.style.top = Math.round(edCv.offsetTop + c.y * s) + 'px';
  edCrop.style.width = Math.round(c.w * s) + 'px';
  edCrop.style.height = Math.round(c.h * s) + 'px';
}

function edSetTool(t) {
  if (t === ED.tool) return;
  if (ED.tool === 'crop') edApplyCrop();
  ED.tool = t;
  edSetToolUI(t);
  if (t === 'crop') {
    ED.crop = { x: 0, y: 0, w: ED.cv.width, h: ED.cv.height };
    edPlaceCrop();
  }
}

function edPushUndo() {
  var cv = ED.cv;
  var c = document.createElement('canvas');
  c.width = cv.width; c.height = cv.height;
  c.getContext('2d').drawImage(cv, 0, 0);
  ED.undo.push(c);
  if (ED.undo.length > 5) ED.undo.shift();
  edUndoBtn.disabled = false;
}

function edUndo() {
  var c = ED.undo.pop();
  if (!c) return;
  ED.dirty = true;
  var cv = ED.cv;
  cv.width = c.width; cv.height = c.height;
  ED.ctx = cv.getContext('2d');
  ED.ctx.drawImage(c, 0, 0);
  ED.crop = { x: 0, y: 0, w: c.width, h: c.height };
  edLayout();
  edUndoBtn.disabled = !ED.undo.length;
}

/* 按选区裁掉，其余像素原样重绘 */
function edApplyCrop() {
  var c = ED.crop, cv = ED.cv;
  if (!c || !cv) return;
  var full = (c.x <= 1 && c.y <= 1 && c.w >= cv.width - 2 && c.h >= cv.height - 2);
  if (full) { ED.crop = { x: 0, y: 0, w: cv.width, h: cv.height }; return; }
  edPushUndo();
  ED.dirty = true;
  var w = Math.max(1, Math.round(c.w)), h = Math.max(1, Math.round(c.h));
  var out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').drawImage(cv, Math.round(c.x), Math.round(c.y), w, h, 0, 0, w, h);
  cv.width = w; cv.height = h;
  ED.ctx = cv.getContext('2d');
  ED.ctx.drawImage(out, 0, 0);
  ED.crop = { x: 0, y: 0, w: w, h: h };
  edLayout();
}

/* 取一小块降采样再按最近邻放大回去 = 马赛克 */
function edDab(x, y) {
  var cv = ED.cv, ctx = ED.ctx, tmp = ED.tmp, tctx = ED.tctx;
  if (!cv || !ctx) return;
  ED.dirty = true;
  /* 笔刷按屏幕直径算，换算回原图像素，保证不同尺寸照片手感一致 */
  var r = (ED.brush / 2) / (ED.scale || 1);
  r = Math.max(4, Math.min(r, Math.min(cv.width, cv.height) / 4));
  var x0 = Math.max(0, Math.round(x - r)), y0 = Math.max(0, Math.round(y - r));
  var x1 = Math.min(cv.width, Math.round(x + r)), y1 = Math.min(cv.height, Math.round(y + r));
  var w = x1 - x0, h = y1 - y0;
  if (w <= 2 || h <= 2) return;

  /* 马赛克颗粒按图片尺寸定，避免小图刷不花、大图刷成糊 */
  var block = Math.max(10, Math.min(30, Math.round(Math.min(cv.width, cv.height) / 38)));
  var bw = Math.max(1, Math.round(w / block)), bh = Math.max(1, Math.round(h / block));
  tmp.width = bw; tmp.height = bh;
  tctx.imageSmoothingEnabled = true;
  tctx.clearRect(0, 0, bw, bh);
  tctx.drawImage(cv, x0, y0, w, h, 0, 0, bw, bh);

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, bw, bh, x0, y0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.restore();
}

function edDabAt(e) {
  var r = edCv.getBoundingClientRect();
  var s = ED.scale || 1;
  var x = (e.clientX - r.left) / s, y = (e.clientY - r.top) / s;
  if (ED.lastPt) {
    var dx = x - ED.lastPt.x, dy = y - ED.lastPt.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    var step = Math.max(3, (ED.brush / 2) / (ED.scale || 1) * 0.6);
    var n = Math.min(80, Math.floor(d / step));
    for (var i = 1; i <= n; i++) edDab(ED.lastPt.x + dx * i / n, ED.lastPt.y + dy * i / n);
    if (!n) edDab(x, y);
  } else {
    edDab(x, y);
  }
  ED.lastPt = { x: x, y: y };
}

function edShowBrush(e) {
  var r = edStage.getBoundingClientRect();
  var d = Math.max(12, ED.brush);
  edBrushEl.style.display = 'block';
  edBrushEl.style.width = d + 'px';
  edBrushEl.style.height = d + 'px';
  edBrushEl.style.left = (e.clientX - r.left) + 'px';
  edBrushEl.style.top = (e.clientY - r.top) + 'px';
}

/* 完成 = 随时可以停下来发。
   当前这张先落成 blob，其余没动过的直接交原文件；顺序按用户选的顺序。 */
function edDone() {
  if (ED.tool === 'crop') edApplyCrop();
  var list = ED.list;
  if (!list || !list.length) return;
  var collect = function () {
    var outs = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var o = it.blob || it.file;
      if (o) outs.push(o);
    }
    var d = ED.doneAll;
    edClose(false);
    if (d && outs.length) d(outs);
  };
  edStash().then(collect, collect);
}

function edClose(cancelled) {
  var cc = ED.cancelCb;
  edEl.classList.remove('on');
  edEl.classList.remove('has-strip');
  ED.on = false; ED.cb = null; ED.cancelCb = null; ED.batch = ''; ED.undo = [];
  ED.list = null; ED.idx = 0; ED.doneAll = null; ED.dirty = false;
  ED.drawing = false; ED.drag = null; ED.lastPt = null;
  edUndoBtn.disabled = true;
  edBrushEl.style.display = 'none';
  if (edStrip) { edStrip.hidden = true; edStrip.innerHTML = ''; }
  if (edCancelTxt) edCancelBtn.textContent = edCancelTxt;
  /* 画布必须真缩到 1×1：1600px 的画布留着不放，连续编辑几次就把内存吃满 */
  if (ED.cv) { ED.cv.width = 1; ED.cv.height = 1; }
  if (ED.tmp) { ED.tmp.width = 1; ED.tmp.height = 1; }
  if (cancelled && cc) cc();
}

/* --- 事件 --- */
$('#edCancel').onclick = function () { edClose(true); };
if (edStrip) edStrip.addEventListener('click', function (e) {
  var b = e.target.closest('.ed-th');
  if (b) edPick(parseInt(b.dataset.i, 10) || 0);
});
$('#edDone').onclick = function () { edDone(); };
$('#edUndo').onclick = function () { edUndo(); };
$('#edReset').onclick = function () {
  ED.crop = { x: 0, y: 0, w: ED.cv.width, h: ED.cv.height };
  edPlaceCrop();
};
(function () {
  var tabs = document.querySelectorAll('.ed-tab');
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].onclick = function () { edSetTool(this.dataset.tool); };
  }
  var bs = document.querySelectorAll('#edSizes button');
  for (var j = 0; j < bs.length; j++) {
    bs[j].onclick = function () {
      ED.brush = parseInt(this.dataset.s, 10) || 26;
      for (var k = 0; k < bs.length; k++) bs[k].classList.toggle('on', bs[k] === this);
    };
  }
})();

edCrop.addEventListener('pointerdown', function (e) {
  var h = e.target.dataset && e.target.dataset.h;
  var c = ED.crop, cv = ED.cv;
  var full = c.x <= 1 && c.y <= 1 && c.w >= cv.width - 2 && c.h >= cv.height - 2;
  if (!h && full) {
    /* 还没缩过：从落点开始拉一个新选区 */
    var rr = edCv.getBoundingClientRect(), sc = ED.scale || 1;
    var ox = edClamp((e.clientX - rr.left) / sc, 0, cv.width);
    var oy = edClamp((e.clientY - rr.top) / sc, 0, cv.height);
    ED.drag = { m: 'new', ox: ox, oy: oy };
    ED.crop = { x: ox, y: oy, w: 2, h: 2 };
    edPlaceCrop();
  } else {
    ED.drag = { m: h || 'move', sx: e.clientX, sy: e.clientY,
                r: { x: c.x, y: c.y, w: c.w, h: c.h } };
  }
  try { edCrop.setPointerCapture(e.pointerId); } catch (x) {}
  e.preventDefault(); e.stopPropagation();
});
edCrop.addEventListener('pointermove', function (e) {
  if (!ED.drag) return;
  var s = ED.scale || 1;
  var dx = (e.clientX - ED.drag.sx) / s, dy = (e.clientY - ED.drag.sy) / s;
  var cv = ED.cv, W = cv.width, H = cv.height;
  var MIN = Math.min(48, W * 0.3, H * 0.3);
  if (ED.drag.m === 'new') {
    var rc = edCv.getBoundingClientRect();
    var cx = edClamp((e.clientX - rc.left) / s, 0, W);
    var cy = edClamp((e.clientY - rc.top) / s, 0, H);
    var w0 = Math.max(MIN, Math.abs(cx - ED.drag.ox));
    var h0 = Math.max(MIN, Math.abs(cy - ED.drag.oy));
    ED.crop = { x: edClamp(Math.min(ED.drag.ox, cx), 0, W - w0),
                y: edClamp(Math.min(ED.drag.oy, cy), 0, H - h0), w: w0, h: h0 };
    edPlaceCrop();
    e.preventDefault();
    return;
  }
  var r = ED.drag.r;
  var n = { x: r.x, y: r.y, w: r.w, h: r.h };
  if (ED.drag.m === 'move') {
    n.x = edClamp(r.x + dx, 0, W - r.w);
    n.y = edClamp(r.y + dy, 0, H - r.h);
  } else {
    if (ED.drag.m.indexOf('w') >= 0) {
      var nx = edClamp(r.x + dx, 0, r.x + r.w - MIN);
      n.w = r.w + (r.x - nx); n.x = nx;
    }
    if (ED.drag.m.indexOf('e') >= 0) n.w = edClamp(r.w + dx, MIN, W - r.x);
    if (ED.drag.m.indexOf('n') >= 0) {
      var ny = edClamp(r.y + dy, 0, r.y + r.h - MIN);
      n.h = r.h + (r.y - ny); n.y = ny;
    }
    if (ED.drag.m.indexOf('s') >= 0) n.h = edClamp(r.h + dy, MIN, H - r.y);
  }
  ED.crop = n;
  edPlaceCrop();
  e.preventDefault();
});
edCrop.addEventListener('pointerup', function () {
  if (ED.drag && ED.drag.m === 'new') {
    var cv = ED.cv, c = ED.crop, MIN = Math.min(48, cv.width * 0.3, cv.height * 0.3);
    if (c.w <= MIN + 2 && c.h <= MIN + 2) { ED.crop = { x: 0, y: 0, w: cv.width, h: cv.height }; edPlaceCrop(); }
  }
  ED.drag = null;
});
edCrop.addEventListener('pointercancel', function () { ED.drag = null; });

edCv.addEventListener('pointerdown', function (e) {
  if (ED.tool !== 'mosaic') return;
  e.preventDefault();
  edPushUndo();
  ED.drawing = true; ED.lastPt = null;
  try { edCv.setPointerCapture(e.pointerId); } catch (x) {}
  edDabAt(e);
});
edCv.addEventListener('pointermove', function (e) {
  if (ED.tool !== 'mosaic') return;
  edShowBrush(e);
  if (!ED.drawing) return;
  e.preventDefault();
  edDabAt(e);
});
edCv.addEventListener('pointerup', function () { ED.drawing = false; ED.lastPt = null; });
edCv.addEventListener('pointercancel', function () { ED.drawing = false; ED.lastPt = null; });
edCv.addEventListener('pointerleave', function () { if (!ED.drawing) edBrushEl.style.display = 'none'; });
window.addEventListener('resize', function () { if (ED.on) edLayout(); });
document.addEventListener('keydown', function (e) { if (ED.on && e.key === 'Escape') { edClose(true); } });
window.addEventListener('orientationchange', function () { setTimeout(function () { if (ED.on) edLayout(); }, 260); });