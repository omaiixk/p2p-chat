/* @module ui/preview @deps - */
/* ================= 图片预览 ================= */
/* 三档：0=缩略(520) 1=中清(1024) 2=原图(1600)。点开只拉中清，想再清楚要再按一次"看原图"。
   为什么分三档：多数人点开只是想看清，1024 就够；把"原图"变成显式动作，
   一次拉取的体积从 300KB+ 降到 100KB 以内，链路上的代价跟着降一个量级。 */
var pvKey = '', pvTier = 0, pvTipTimer = null;
var pvList = [], pvIdx = 0, pvSwiped = 0;   /* 列表：相册里连着的几张，单图就只有一项 */
var pvFid = '', pvMid = '', pvTo = '', pvCanFull = false, pvIsNotice = false;

/* ===== 预览换图：每页两层，换清晰度时只在这页里淡入，位置一动不动 ===== */
var pvAnimT = null;
/* 手势与缩放状态：s=缩放，tx/ty=以容器中心为原点的位移 */
var pg = { s:1, tx:0, ty:0, ptrs:{}, mode:'', sx:0, sy:0, lx:0, lt:0, v:0,
           s0:1, tx0:0, ty0:0, d0:1, mx0:0, my0:0, tapT:0, tapX:0, tapY:0,
           moved:0, startT:0 };

function pvCnt(o) { var n = 0, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n++; return n; }
function pvFirstPtr() { for (var k in pg.ptrs) if (Object.prototype.hasOwnProperty.call(pg.ptrs, k)) return pg.ptrs[k]; return null; }
function pvSlideEl(i) { return document.querySelector('#pvTrack .pv-slide[data-i="' + i + '"]'); }
function pvStageW() { var st = $('#preview .pv-stage'); return (st && st.clientWidth) || window.innerWidth; }

function pvSetSrc(url, fade) {
  var sl = pvSlideEl(pvIdx);
  if (!sl) return;
  var a = sl.querySelector('img.pv-img'), b = sl.querySelector('img.pv-ghost');
  if (!a || !b) return;
  if (!url) {
    a.classList.remove('on'); b.classList.remove('on');
    a.removeAttribute('src'); b.removeAttribute('src');
    return;
  }
  if (a.getAttribute('src') === url) return;
  if (!fade) {
    a.src = url; a.classList.add('on');
    b.classList.remove('on'); b.removeAttribute('src');
    return;
  }
  b.onload = function () {
    b.onload = b.onerror = null;
    b.classList.add('on');
    b.style.transform = a.style.transform;
    setTimeout(function () {
      a.src = b.src; a.classList.add('on');
      b.classList.remove('on');
      setTimeout(function () { b.removeAttribute('src'); }, 300);
    }, 300);
  };
  b.onerror = function () {
    b.onload = b.onerror = null;
    a.src = url; a.classList.add('on');
  };
  b.src = url;
}
/* 消息里的图换清晰档：先解码再换，换完淡入一下，不留空白 */
function swapPic(el, url) {
  if (!el) return;
  var t = new Image();
  t.onload = function () {
    el.src = url;
    el.classList.remove('hd-in'); void el.offsetWidth; el.classList.add('hd-in');
  };
  t.onerror = function () { el.src = url; };
  t.src = url;
}

function pvTip(text, bad) {
  var t = $('#pvTip');
  if (!t) return;
  t.textContent = text || '';
  t.className = (text ? 'on' : '') + (bad ? ' bad' : '');
  clearTimeout(pvTipTimer);
  if (text && !bad) pvTipTimer = setTimeout(function () { t.className = ''; }, 2400);
}
function pvSyncFullBtn() {
  var b = $('#pvFull');
  if (!b) return;
  b.hidden = !(pvTier === 1 && pvCanFull && !!pvFid);
}
function pvClose() {
  var p = $('#preview');
  if (!p) return;
  p.classList.remove('on');
  var tr = $('#pvTrack');
  if (tr) { tr.classList.remove('anim'); tr.style.transform = 'translate3d(0,0,0)'; tr.innerHTML = ''; }
  pgReset();
  pvKey = ''; pvTier = 0; pvFid = ''; pvCanFull = false; pvIsNotice = false;
  pvList = []; pvIdx = 0;
  pvSyncNav(); pvSyncFullBtn(); pvTip('');
}
function hasFullFor(fid) {
  var yes = false;
  S.msgs.forEach(function (r) { if (r.fid === fid && r.hasFull && (r.hdTier || 0) < 2) yes = true; });
  return yes;
}
/* 列表里的一项：相册存 cell 引用，切回来时读 DOM 上的最新清晰度；单图存快照 */
function pvItemAt(i) {
  var it = pvList[i];
  if (!it) return null;
  var c = it.cell;
  if (!c) return { url: it.url || '', fid: it.fid || '', mid: it.mid || '', hd: !!it.hd, full: !!it.full, tier: it.tier || 0 };
  var im = c.querySelector('img');
  var box = c.closest('.msg');
  return {
    url: (im && im.src) || c.dataset.thumb || '',
    fid: c.dataset.fid || '',
    mid: box ? (box.dataset.mid || '') : '',
    hd: c.dataset.hd === '1',
    full: c.dataset.full === '1',
    tier: Number(c.dataset.tier || 0)
  };
}
/* 一次把所有页铺进轨道：相邻页的气泡/缩略图早就在内存里，翻页不用等加载 */
function pvBuildSlides() {
  var tr = $('#pvTrack');
  if (!tr) return;
  var h = '';
  for (var i = 0; i < pvList.length; i++) {
    var it = pvItemAt(i) || {};
    h += '<div class="pv-slide" data-i="' + i + '">' +
      '<img class="pv-img" alt="" draggable="false"' + (it.url ? ' src="' + esc(it.url) + '"' : '') + '>' +
      '<img class="pv-img pv-ghost" alt="" draggable="false">' +
      '</div>';
  }
  tr.innerHTML = h;
}
function openPreview(url, opt) {
  opt = opt || {};
  pvIsNotice = !!opt.nt;
  if (opt.list && opt.list.length) { pvList = opt.list; pvIdx = Math.max(0, opt.idx || 0); }
  else {
    pvList = [{ url: url, fid: opt.fid || '', mid: opt.mid || '', hd: !!opt.hd, full: !!opt.full, tier: opt.tier || 0 }];
    pvIdx = 0;
  }
  $('#preview').classList.add('on');
  pgReset();
  pvBuildSlides();
  pvMoveTo(pvIdx, false);
  pvGo(pvIdx, true);
}
function pvGo(i, first) {
  var it = pvItemAt(i);
  if (!it) return;
  pvIdx = i;
  pvFid = it.fid;
  pvMid = it.mid;
  pvKey = pvFid;
  var rec = pvMid ? S.msgs.get(pvMid) : null;
  pvTo = (rec && rec.owner) ? rec.owner : '';
  pvTier = it.tier || (rec && rec.hdTier) || 0;
  pvCanFull = !!(it.full || (rec && rec.hasFull));
  pgReset();
  pvSetSrc((rec && rec.fullUrl) || it.url, !first);
  pvSyncNav();

  if (pvIsNotice) {
    pvFid = pvFid || S.noticeHdId;
    pvTo = S.hostId || (APP + '-' + S.code);
    pvCanFull = false;
    if (S.noticeHdBlob) { pvSetSrc(URL.createObjectURL(S.noticeHdBlob), false); pvTier = 2; pvSyncFullBtn(); pvTip(''); return; }
    pvTip(TR('高清加载中…'));
    requestHd(pvFid, '', pvTo, 'full');
    pvSyncFullBtn();
    return;
  }
  pvSyncFullBtn();
  if (pvTier >= 1) { pvTip(''); return; }
  if (it.hd || (rec && rec.hasHd)) {
    pvTip(TR('高清加载中…'));
    requestHd(pvFid, pvMid, pvTo, 'mid');
  } else pvTip('');
}
/* 轨道位置：只有这里会改 translateX，跟手和落位都走它 */
function pvMoveTo(i, anim) {
  var tr = $('#pvTrack');
  if (!tr) return;
  var W = pvStageW();
  if (anim) {
    tr.classList.add('anim');
    clearTimeout(pvAnimT);
    pvAnimT = setTimeout(function () { tr.classList.remove('anim'); }, 360);
  } else {
    tr.classList.remove('anim');
  }
  tr.style.transform = 'translate3d(' + (-i * W) + 'px,0,0)';
}
/* 跟手时的实时位置：到头了给一点阻尼，让人知道没得翻了 */
function pvTrackRaw(X, dx) {
  var tr = $('#pvTrack');
  if (!tr) return;
  var W = pvStageW();
  if ((pvIdx === 0 && dx > 0) || (pvIdx === pvList.length - 1 && dx < 0)) X = -pvIdx * W + dx * 0.3;
  tr.classList.remove('anim');
  tr.style.transform = 'translate3d(' + X + 'px,0,0)';
}
/* contain 之后图片真正占多大，用来算放大后的平移边界 */
function pvContentBox() {
  var st = $('#preview .pv-stage'), sl = pvSlideEl(pvIdx);
  var im = sl && sl.querySelector('img.pv-img');
  var W = (st && st.clientWidth) || window.innerWidth;
  var H = (st && st.clientHeight) || window.innerHeight;
  var nw = (im && im.naturalWidth) || W, nh = (im && im.naturalHeight) || H;
  var k = Math.min(W / nw, H / nh);
  return { W: W, H: H, cw: nw * k, ch: nh * k };
}
function pgClamp() {
  var b = pvContentBox();
  var mx = Math.max(0, (b.cw * pg.s - b.W) / 2);
  var my = Math.max(0, (b.ch * pg.s - b.H) / 2);
  pg.tx = Math.min(mx, Math.max(-mx, pg.tx));
  pg.ty = Math.min(my, Math.max(-my, pg.ty));
}
function pgReset() {
  pg.s = 1; pg.tx = 0; pg.ty = 0; pg.mode = ''; pg.ptrs = {};
  var sl = pvSlideEl(pvIdx);
  if (sl) {
    Array.prototype.forEach.call(sl.querySelectorAll('img'), function (im) {
      im.style.transition = 'none'; im.style.transform = '';
    });
  }
}
function pvZoom(anim) {
  var sl = pvSlideEl(pvIdx);
  if (!sl) return;
  var tf = 'translate3d(' + pg.tx + 'px,' + pg.ty + 'px,0) scale(' + pg.s + ')';
  Array.prototype.forEach.call(sl.querySelectorAll('img'), function (im) {
    im.style.transition = anim ? 'transform .22s cubic-bezier(.2,.7,.3,1)' : 'none';
    im.style.transform = tf;
  });
}
/* 双击：点哪儿放大哪儿，再双击退回整张 */
function pvToggleZoom(e) {
  var st = $('#preview .pv-stage');
  if (!st) return;
  var r = st.getBoundingClientRect();
  var px = e.clientX - (r.left + r.width / 2);
  var py = e.clientY - (r.top + r.height / 2);
  if (pg.s > 1.4) { pg.s = 1; pg.tx = 0; pg.ty = 0; }
  else {
    var ns = 2.5 / pg.s;
    pg.tx = px - (px - pg.tx) * ns;
    pg.ty = py - (py - pg.ty) * ns;
    pg.s = 2.5;
    pgClamp();
  }
  pvZoom(true);
}
/* 上一张 / 下一张：到头就停，不循环 */
function pvStep(d) {
  var n = pvList.length;
  if (n < 2) return;
  var i = pvIdx + d;
  if (i < 0 || i >= n) return;
  pvSwiped = Date.now();
  pvMoveTo(i, true);
  pvGo(i, false);
}
function pvSyncNav() {
  var n = pvList.length;
  var a = $('#pvPrev'), b = $('#pvNext'), c = $('#pvCount');
  if (a) a.hidden = !(n > 1 && pvIdx > 0);
  if (b) b.hidden = !(n > 1 && pvIdx < n - 1);
  if (c) c.textContent = n > 1 ? (pvIdx + 1) + ' / ' + n : '';
}
/* 图片盒子是满屏的（object-fit 只在里面留黑边），所以"点图不关"必须按内容区判断，
   否则点黑边也关不掉。放大状态下一律算在图上，免得挪一挪就把预览关了。 */
function pvHitImage(e) {
  if (pg.s > 1.02) return true;
  var sl = pvSlideEl(pvIdx);
  var im = sl && sl.querySelector('img.pv-img');
  if (!im || !im.naturalWidth || !im.naturalHeight) return false;
  var r = im.getBoundingClientRect();
  var k = Math.min(r.width / im.naturalWidth, r.height / im.naturalHeight);
  var w = im.naturalWidth * k, h = im.naturalHeight * k;
  var x = e.clientX - (r.left + (r.width - w) / 2);
  var y = e.clientY - (r.top + (r.height - h) / 2);
  return x >= 0 && y >= 0 && x <= w && y <= h;
}
$('#preview').onclick = function (e) {
  if (e.target.closest('#pvFull')) return;
  if (e.target.closest('.cl')) { pvClose(); return; }
  if (e.target.closest('#pvPrev')) { pvStep(-1); return; }
  if (e.target.closest('#pvNext')) { pvStep(1); return; }
};
$('#preview').addEventListener('dragstart', function (e) { e.preventDefault(); });

/* 单指横滑跟手翻页；放大后单指平移；双指捏合；双击缩放 */
$('#preview').addEventListener('pointerdown', function (e) {
  if (e.target.closest('.cl, #pvFull, #pvPrev, #pvNext')) return;
  var st = $('#preview .pv-stage');
  if (!st) return;
  var r = st.getBoundingClientRect();
  pg.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
  pg.moved = 0;
  var n = pvCnt(pg.ptrs);
  if (n === 1) {
    pg.mode = pg.s > 1.005 ? 'pan' : '';
    pg.sx = e.clientX; pg.sy = e.clientY;
    pg.tx0 = pg.tx; pg.ty0 = pg.ty;
    pg.lx = e.clientX; pg.lt = e.timeStamp || Date.now(); pg.v = 0;
    pg.startT = e.timeStamp || Date.now();
    try { e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId); } catch (err) {}
  } else if (n === 2) {
    var ids = []; for (var k in pg.ptrs) if (Object.prototype.hasOwnProperty.call(pg.ptrs, k)) ids.push(k);
    var A = pg.ptrs[ids[0]], B = pg.ptrs[ids[1]];
    pg.d0 = Math.sqrt(Math.pow(A.x - B.x, 2) + Math.pow(A.y - B.y, 2)) || 1;
    pg.s0 = pg.s; pg.tx0 = pg.tx; pg.ty0 = pg.ty;
    pg.mx0 = (A.x + B.x) / 2 - (r.left + r.width / 2);
    pg.my0 = (A.y + B.y) / 2 - (r.top + r.height / 2);
    pg.mode = 'pinch';
  }
});
$('#preview').addEventListener('pointermove', function (e) {
  var p = pg.ptrs[e.pointerId];
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  var st = $('#preview .pv-stage');
  if (!st) return;
  var r = st.getBoundingClientRect();

  if (pvCnt(pg.ptrs) >= 2) {
    var ids = []; for (var k in pg.ptrs) if (Object.prototype.hasOwnProperty.call(pg.ptrs, k)) ids.push(k);
    var A = pg.ptrs[ids[0]], B = pg.ptrs[ids[1]];
    var d = Math.sqrt(Math.pow(A.x - B.x, 2) + Math.pow(A.y - B.y, 2)) || 1;
    var s = Math.min(4, Math.max(1, pg.s0 * d / pg.d0));
    var mx = (A.x + B.x) / 2 - (r.left + r.width / 2);
    var my = (A.y + B.y) / 2 - (r.top + r.height / 2);
    /* 让两指中点下的那块画面跟着手指走，而不是围绕画面中心缩放 */
    pg.tx = mx - (pg.mx0 - pg.tx0) / pg.s0 * s;
    pg.ty = my - (pg.my0 - pg.ty0) / pg.s0 * s;
    pg.s = s;
    pgClamp(); pvZoom(false);
    return;
  }
  if (pg.mode === 'pinch') {
    pg.mode = pg.s > 1.005 ? 'pan' : '';
    var f = pvFirstPtr(); pg.sx = f ? f.x : e.clientX; pg.sy = f ? f.y : e.clientY;
    pg.tx0 = pg.tx; pg.ty0 = pg.ty; pg.moved = 1;
    return;
  }
  var dx = e.clientX - pg.sx, dy = e.clientY - pg.sy;
  if (!pg.mode) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (pg.s > 1.005) pg.mode = 'pan';
    else if (Math.abs(dx) > Math.abs(dy) * 1.1) pg.mode = 'swipe';
    else pg.mode = 'vnone';
  }
  if (pg.mode === 'vnone') return;
  if (!pg.moved) $('#preview').classList.add('drag');
  pg.moved = 1;
  var now = e.timeStamp || Date.now();
  pg.v = now > pg.lt ? (e.clientX - pg.lx) / (now - pg.lt) : pg.v;
  pg.lx = e.clientX; pg.lt = now;

  if (pg.mode === 'pan') {
    pg.tx = pg.tx0 + dx; pg.ty = pg.ty0 + dy;
    pgClamp(); pvZoom(false);
  } else if (pg.mode === 'swipe') {
    pvTrackRaw(-pvIdx * pvStageW() + dx, dx);
  }
});
function pvRelease(e) {
  var p = pg.ptrs[e.pointerId];
  if (!p) return;
  $('#preview').classList.remove('drag');
  delete pg.ptrs[e.pointerId];
  var n = pvCnt(pg.ptrs);
  if (n === 1) {
    var f = pvFirstPtr();
    pg.mode = pg.s > 1.005 ? 'pan' : '';
    pg.sx = f.x; pg.sy = f.y;
    pg.tx0 = pg.tx; pg.ty0 = pg.ty; pg.moved = 1;
    return;
  }
  if (n > 1) return;
  if (pg.mode === 'pinch') {
    if (pg.s <= 1.02) { pg.s = 1; pg.tx = 0; pg.ty = 0; pvZoom(true); }
    else { pgClamp(); pvZoom(true); }
    pg.mode = '';
    return;
  }
  var dx = e.clientX - pg.sx;
  if (pg.mode === 'swipe') {
    var W = pvStageW(), d = 0;
    if (dx < -W * 0.2 || pg.v < -0.45) d = 1;
    else if (dx > W * 0.2 || pg.v > 0.45) d = -1;
    var ni = pvIdx + d;
    if (d && ni >= 0 && ni < pvList.length) pvStep(d);
    else pvMoveTo(pvIdx, true);
    pg.mode = '';
    return;
  }
  if (pg.mode === 'pan' && pg.moved) {
    if (pg.s <= 1.02) { pg.s = 1; pg.tx = 0; pg.ty = 0; pvZoom(true); }
    else { pgClamp(); pvZoom(true); }
    pg.mode = '';
    return;
  }
  var quick = (e.timeStamp || Date.now()) - pg.startT < 400;
  if (!pg.moved && quick) {
    if (!pvHitImage(e)) { pvClose(); pg.mode = ''; return; }
    var t = Date.now();
    if (t - pg.tapT < 300 && Math.abs(e.clientX - pg.tapX) < 44 && Math.abs(e.clientY - pg.tapY) < 44) {
      pg.tapT = 0; pvToggleZoom(e); pg.mode = '';
      return;
    }
    pg.tapT = t; pg.tapX = e.clientX; pg.tapY = e.clientY;
  }
  pg.mode = '';
}
$('#preview').addEventListener('pointerup', pvRelease);
$('#preview').addEventListener('pointercancel', function (e) {
  delete pg.ptrs[e.pointerId];
  if (!pvCnt(pg.ptrs)) { pg.mode = ''; }
});
window.addEventListener('resize', function () {
  var p = $('#preview');
  if (p && p.classList.contains('on')) pvMoveTo(pvIdx, false);
});
document.addEventListener('keydown', function (e) {
  if (!$('#preview').classList.contains('on')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); pvStep(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); pvStep(1); }
});
$('#pvFull').onclick = function (e) {
  e.stopPropagation();
  if (!pvFid) return;
  this.hidden = true;
  pvTip(TR('原图加载中…'));
  requestHd(pvFid, pvMid, pvTo, 'full');
};

/* ================= 中清 / 原图按需拉取 ================= */
/* 只有原图持有者才会应答：中间节点收到 hd-need 只转发，不替人答。
   代价是发送者离线就只能看缩略图——这一点在界面上明说，不装作能拿到。 */
function requestHd(fid, mid, to, tier) {
  if (!fid) return;
  tier = tier === 'full' ? 'full' : 'mid';
  var key = fid + '|' + tier;

  var own = S.fulls.get(fid);
  if (own) {
    var b = tier === 'full' ? own.full : (own.mid || own.full);
    if (b) { applyHd({ ofid: fid, tier: tier }, b); return; }
  }
  var cached = S.hdCache.get(key);
  if (cached) { applyHd({ ofid: fid, tier: tier }, cached); return; }

  if (!to) { pvTip(TR('这张图没有可用的清晰版本'), true); return; }
  if (to !== S.myId && S.members.size >= 1 && !S.members.has(to)) {
    pvTip(TR('发送者不在线，只能看这张小图'), true);
    return;
  }
  if (S.hdWant.has(key)) return;
  if (mid) {
    var rec = S.msgs.get(mid);
    if (rec && (rec.hdTier || 0) >= (tier === 'full' ? 2 : 1)) return;
  }
  S.hdWant.set(key, { ts: Date.now() });
  routeSend({ t: 'hd-need', fid: fid, mid: mid || '', to: to, tier: tier });
  setTimeout(function () {
    if (!S.hdWant.has(key)) return;
    S.hdWant.delete(key);
    if (pvKey === fid) pvTip(TR('没取到，发送者可能已离线'), true);
  }, HD_WAIT_MS);
}

function onHdNeed(d) {
  if (!d.to || d.to !== S.myId || !d.fid) return;
  var tier = d.tier === 'full' ? 'full' : 'mid';
  var blob = null;
  if (d.fid && d.fid === S.noticeHdId && S.noticeHdBlob) blob = S.noticeHdBlob;
  if (!blob) {
    var own = S.fulls.get(d.fid);
    if (own) blob = tier === 'full' ? own.full : (own.mid || own.full);
  }
  if (!blob) {
    routeSend({ t: 'hd-nope', ofid: d.fid, tier: tier, to: d.from || '' });
    return;
  }
  var ck = d.fid + '|' + tier;
  var last = S.hdCool.get(ck) || 0;
  if (Date.now() - last < HD_COOL_MS) return;      /* 刚给过同一张，别重复推 */
  S.hdCool.set(ck, Date.now());
  setTimeout(function () {
    sendTier(d.fid, blob, d.mid || '', d.from || '', tier);
  }, 80 + Math.random() * 160);
}

/* 没图可给：立刻回绝，别让对面干等 12 秒 */
function onHdNope(d) {
  if (!d.to || d.to !== S.myId) return;
  var key = d.ofid + '|' + (d.tier === 'full' ? 'full' : 'mid');
  if (!S.hdWant.has(key)) return;
  S.hdWant.delete(key);
  if (pvKey === d.ofid) pvTip(TR('这张图已经没有更清晰的版本了'), true);
}

/* 每一档的流都用一个不重复的 fid：同一个 ofid 反复请求不会撞上上一次的接收缓冲 */
function sendTier(ofid, blob, mid, to, tier) {
  var fid = ofid + '#' + (tier === 'full' ? 'f' : 'm') + '#' + Math.random().toString(36).slice(2, 7);
  var total = Math.max(1, Math.ceil(blob.size / CHUNK));
  routeSend({
    t: 'file-begin', fid: fid, ofid: ofid, mid: mid || '', to: to || '', hd: true, tier: tier,
    kind: 'image', name: 'hd', mime: blob.type || 'image/jpeg',
    size: blob.size, total: total, from: S.myId, ts: Date.now()
  });
  blob.arrayBuffer().then(function (buf) {
    var chain = Promise.resolve();
    for (var seq = 0; seq < total; seq++) {
      (function (seq) {
        chain = chain.then(function () {
          var start = seq * CHUNK;
          var chunk = buf.slice(start, Math.min(start + CHUNK, blob.size));
          /* 大于 16KiB 的块由 Trystero 自动提升为直连；块幂等，中途换路不会坏 */
          routeSend({ t: 'file-chunk', fid: fid, seq: seq, data: chunk, to: to || '' });
        });
      })(seq);
    }
    return chain;
  }).then(function () {
    routeSend({ t: 'file-end', fid: fid, to: to || '' });
  });
}

/* 容量仍然是 VID_KEEP=3，但优先淘汰已经沉默的普通副本；
   刚收完整、刚服务过别人的源不会被陈旧条目挤在错误的一端。 */
function trimSources(map) {
  var now = Date.now();
  while (map.size > VID_KEEP) {
    var victim = null, oldestActive = null;
    map.forEach(function (v, k) {
      var m = S.activeSrc.get(k);
      var active = m && now - m.ts <= SRC_ACTIVE_MS;
      if (!active && !victim) victim = k;
      if (!oldestActive) oldestActive = k;
    });
    var key = victim || oldestActive;
    if (key === undefined) break;
    map.delete(key);
    if (!srcOf(key)) S.activeSrc.delete(key);
  }
}

function trimMap(map, max) {
  while (map.size > max) {
    var k = map.keys().next().value;
    if (k === undefined) break;
    map.delete(k);
  }
}
function hdCacheDeletePrefix(fid) {
  if (!fid) return;
  Array.from(S.hdCache.keys()).forEach(function (k) {
    if (k.indexOf(fid + '|') === 0) S.hdCache.delete(k);
  });
}
function hdCachePut(key, blob) {
  if (S.hdCache.has(key)) S.hdCache.delete(key);
  S.hdCache.set(key, blob);
  trimMap(S.hdCache, HD_CACHE_MAX);
}

/* 中清/原图到齐：换掉气泡里的图、换掉预览里的图。只升不降。 */
function applyHd(meta, blob) {
  var ofid = meta.ofid || '';
  var tier = meta.tier === 'full' ? 'full' : 'mid';
  var lvl = tier === 'full' ? 2 : 1;
  S.hdWant.delete(ofid + '|' + tier);

  if (meta.nt || String(ofid).indexOf('nt-') === 0) {
    S.noticeHdBlob = blob; S.noticeHdTier = 2;
    noticeApplyHd(URL.createObjectURL(blob));
    return;
  }
  hdCachePut(ofid + '|' + tier, blob);

  var cell = document.querySelector('.cell[data-fid="' + ofid + '"]');
  if (cell && lvl > Number(cell.dataset.tier || 0)) {
    var cu = URL.createObjectURL(blob);
    var ci = cell.querySelector('img');
    if (ci) swapPic(ci, cu); else fillSlot(cell, cu, ofid);
    cell.dataset.tier = String(lvl);
    if (lvl >= 2) { cell.removeAttribute('data-hd'); cell.removeAttribute('data-full'); }
  }

  var keepFull = false;
  S.msgs.forEach(function (rec) {
    if (rec.fid !== ofid) return;
    if ((rec.hdTier || 0) >= lvl) { if (rec.hasFull && lvl < 2) keepFull = true; return; }
    var url = URL.createObjectURL(blob);
    if (rec.url) { try { URL.revokeObjectURL(rec.url); } catch (e) {} }
    rec.url = url;
    rec.hdTier = lvl;
    if (lvl >= 2) { rec.fullUrl = url; rec.hasFull = false; } else { keepFull = keepFull || !!rec.hasFull; }
    var im = rec.el && rec.el.querySelector('.body img.pic');
    if (im) swapPic(im, url);
  });

  if (pvKey === ofid && lvl > pvTier) {
    pvSetSrc(URL.createObjectURL(blob), true);
    pvTier = lvl;
    pvCanFull = lvl === 1 && (keepFull || hasFullFor(ofid));
    pvSyncFullBtn();
    pvTip(lvl >= 2 ? TR('已加载原图') : TR('已加载高清'));
  }
}