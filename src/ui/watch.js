/* @module ui/watch @deps ui/call */
/* ================= 一起看：同步播放同一份视频 =================
   不推流、不做屏幕共享，两个人各自拿同一份文件本地解码，只同步"播放状态"。
   这是 Syncplay / Teleparty / Jellyfin SyncPlay 那一类的做法：画质就是原片，
   带宽只在传文件时用一次，iOS 也能跑（getDisplayMedia 在 iOS Safari 上根本不存在）。

   同步模型：操作的人立刻本地执行并广播一条 op，收到的人照着执行；
   发起方每 2.5 秒再报一次"我播到哪了"，另一端只做校正，不反向纠正。
   这样谁都能拖，但最终收敛到一个状态——不需要时钟对齐，也不需要服务端仲裁。

   一个必须处理的声音问题：通话麦克风是开着的，本地放出来的声音会被它收进去
   再传给对方，那边就会听到两遍、还带延迟。所以进这一层默认先闭麦，
   想边看边聊就戴上耳机再自己打开。 */

var WATCH = {
  on: false, host: false, peer: '', fid: '', name: '',
  seeking: false, dragging: false, lastDrag: 0,
  lag: 0.09,              /* 单向延迟估计：tick 里的 pos 到我手上已经过去这么久 */
  tick: null, pump: null,
  peerBuf: false, selfBuf: false, holdPlay: false, holdT: null, bootT: null,
  opAt: 0,                /* 最近一次操作时刻：挡住"旧 tick 把刚做的操作顶回去" */
  muteWas: false, gateTried: false
};

var watchPaneEl = $('#watchPane'), watchVEl = $('#watchV'), watchNameEl = $('#watchName'),
    watchCurEl = $('#watchCur'), watchDurEl = $('#watchDur'), watchSeekEl = $('#watchSeek'),
    watchPlayBtn = $('#watchPlay'), watchTipEl = $('#watchTip'), watchGateEl = $('#watchGate'),
    callWatchBtn = $('#callWatch');

function watchFmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
}
function watchSig(sig) {
  if (WATCH.peer) callSig(WATCH.peer, sig);
}
function watchTip(txt) {
  if (!txt) { watchTipEl.hidden = true; watchTipEl.textContent = ''; return; }
  watchTipEl.textContent = txt;
  watchTipEl.hidden = false;
}
function watchBar() {
  var dur = (watchVEl && isFinite(watchVEl.duration) ? watchVEl.duration : 0) || 0;
  var cur = (watchVEl && isFinite(watchVEl.currentTime) ? watchVEl.currentTime : 0) || 0;
  watchCurEl.textContent = watchFmt(cur);
  watchDurEl.textContent = watchFmt(dur);
  if (!WATCH.dragging && dur > 0) {
    watchSeekEl.value = String(Math.round(Math.min(1, cur / dur) * 1000));
  }
  var paused = !watchVEl || watchVEl.paused;
  var u = watchPlayBtn.querySelector('use');
  if (u) {
    var id = paused ? '#i-play' : '#i-pause';
    if (u.getAttribute('href') !== id) {
      u.setAttribute('href', id);
      try { u.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', id); } catch (e) {}
    }
  }
}

/* ---------- 打开 / 关闭 ---------- */

function watchShow(name) {
  WATCH.on = true;
  WATCH.name = name || '';
  watchPaneEl.hidden = false;
  watchNameEl.textContent = name || TR('视频');
  watchGateEl.hidden = true;
  watchBar();
  callWatchBtn.hidden = true;
}

/* blob 就绪之前可能还在传：这里等到 URL 出现再给播放器挂源 */
function watchWaitBlob(fid, cb) {
  clearInterval(WATCH.pump);
  var t0 = Date.now();
  WATCH.pump = setInterval(function () {
    if (!WATCH.on) { clearInterval(WATCH.pump); WATCH.pump = null; return; }
    var rec = DM.blobs.get(fid);
    if (rec && rec.url) {
      clearInterval(WATCH.pump); WATCH.pump = null;
      cb(rec.url);
      return;
    }
    if (Date.now() - t0 > 180000) {
      clearInterval(WATCH.pump); WATCH.pump = null;
      watchTip(TR('视频没传过来，对方可能离线了'));
      return;
    }
    var it = DM.inc.get(fid);
    if (it && it.total) {
      watchTip(TR('正在接收视频 ') + Math.round(it.got / it.total * 100) + '%');
    }
  }, 250);
}

function watchAttach(url) {
  /* 只赋 src：src 本身就会触发加载，额外 load() 会把刚起来的 play 打断，
     报的是 AbortError，看起来就像"点了播放没反应" */
  watchVEl.src = url;
  watchBar();
}

/* 进这一层先闭麦：不放它，本地声音会被麦克风收进去，对面听到的是两遍 */
function watchMuteForPlayback() {
  WATCH.muteWas = !!CALL.muted;
  if (CALL.st === 'active' && !CALL.muted) callSetMute(true);
}

function watchClose(send) {
  if (!WATCH.on) return;
  if (send) watchSig({ a: 'watch', ev: 'close' });
  WATCH.on = false; WATCH.host = false; WATCH.peer = '';
  WATCH.fid = ''; WATCH.name = '';
  WATCH.peerBuf = false; WATCH.selfBuf = false; WATCH.holdPlay = false;
  clearTimeout(WATCH.bootT); WATCH.bootT = null;
  WATCH.seeking = false; WATCH.dragging = false;
  clearInterval(WATCH.tick); WATCH.tick = null;
  clearInterval(WATCH.pump); WATCH.pump = null;
  clearTimeout(WATCH.holdT); WATCH.holdT = null;
  try { watchVEl.pause(); } catch (e) {}
  watchVEl.removeAttribute('src');
  try { watchVEl.load(); } catch (e) {}
  watchPaneEl.hidden = true;
  watchGateEl.hidden = true;
  watchTip('');
  /* 只有"是我们自己关的麦"才还原，中途手动开过就别硬关回去 */
  if (!WATCH.muteWas && CALL.muted && CALL.st === 'active') callSetMute(false);
  callWatchBtn.hidden = CALL.st !== 'active';
}

/* 通话结束时由 callEnd 调 */
function watchEnd() {
  if (WATCH.on) watchClose(false);
}

/* ---------- 控制 ---------- */

function watchPlay() {
  if (!watchVEl.src || !WATCH.on) return;
  var p = watchVEl.play();
  if (!p || !p.catch) return;
  p.catch(function (e) {
    var nm = (e && e.name) || '';
    console.warn('[watch] 播放没起来', nm, e && e.message);
    /* 加载还没到位时 play 会被 abort：等 canplay 再试一次，别急着弹"点一下" */
    if (nm === 'AbortError') {
      var once = function () {
        watchVEl.removeEventListener('canplay', once);
        if (WATCH.on) watchPlay();
      };
      watchVEl.addEventListener('canplay', once);
      return;
    }
    watchGateEl.hidden = false;
  });
}

function watchOp(op, pos) {
  if (!WATCH.on) return;
  WATCH.opAt = Date.now();
  watchSig({ a: 'watch', ev: 'op', op: op, pos: pos });
}

function watchApplyOp(sig) {
  if (!WATCH.on || !watchVEl.src) return;
  WATCH.opAt = Date.now();
  /* 对方的操作说了算：刚才那条"我在缓冲"的等待就别再把我拉起来了 */
  WATCH.holdPlay = false;
  var pos = Number(sig.pos);
  var gap = Math.abs((watchVEl.currentTime || 0) - pos);
  /* 暂停时把两边拉到同一帧，不然一边停在 8.3 一边停在 8.5，看起来像差了半秒 */
  var needSeek = sig.op === 'seek' || (sig.op === 'pause' ? gap > 0.25 : gap > 0.45);
  if (isFinite(pos) && needSeek) {
    try { watchVEl.currentTime = pos; } catch (e) {}
  }
  if (sig.op === 'play') watchPlay();
  else if (sig.op === 'pause') {
    try { watchVEl.pause(); } catch (e) {}
    watchVEl.playbackRate = 1;   /* 追赶用的倍速别留在暂停状态里 */
  }
  watchBar();
}

/* 只发起方会推 tick；另一端按"现在应该到哪了"校正 */
function watchApplyTick(sig) {
  if (!WATCH.on || !watchVEl.src) return;
  if (WATCH.dragging || WATCH.seeking) return;
  /* 刚操作过就先别校正：在途的 tick 描述的是操作之前的状态，
     这时候照着它摆等于把刚做的事顶回去，看起来就是"按了没反应" */
  if (Date.now() - WATCH.opAt < 900) return;
  var playing = !!sig.playing;
  var base = Number(sig.pos) || 0;
  var target = base + (playing ? WATCH.lag : 0);
  var diff = target - (watchVEl.currentTime || 0);
  if (playing) {
    if (Math.abs(diff) > 0.4) {
      /* 差得太多就别追了，直接跳到位——硬追会把画面拖成慢动作 */
      try { watchVEl.currentTime = target; } catch (e) {}
      watchVEl.playbackRate = 1;
    } else if (Math.abs(diff) > 0.07) {
      /* 差一点点就用播放速度追：画面不跳，几十毫秒的偏差一两秒内收掉 */
      watchVEl.playbackRate = diff > 0 ? 1.08 : 0.92;
    } else {
      watchVEl.playbackRate = 1;
    }
    if (watchVEl.paused) watchPlay();
  } else {
    if (!watchVEl.paused) { try { watchVEl.pause(); } catch (e) {} }
    if (Math.abs(base - (watchVEl.currentTime || 0)) > 0.4) {
      try { watchVEl.currentTime = base; } catch (e) {}
    }
    watchVEl.playbackRate = 1;
  }
  watchBar();
}

function watchBuf(on) {
  if (WATCH.selfBuf === !!on) return;
  WATCH.selfBuf = !!on;
  watchSig({ a: 'watch', ev: 'buf', on: on ? 1 : 0 });
  if (on) watchTip(TR('网络有点慢，正在缓冲…'));
  else if (!WATCH.peerBuf) watchTip('');
}

/* ---------- 发起 / 接收 ---------- */

function watchStart(file) {
  if (CALL.st !== 'active') return toast(TR('接通之后再一起看'));
  if (!file) return;
  if (file.size > 50 * 1024 * 1024) return toast(TR('视频超过 50MB，发不了'));
  var fid = 'dm' + uid();
  WATCH.peer = CALL.uid;
  WATCH.host = true;
  WATCH.fid = fid;
  watchMuteForPlayback();
  watchShow(file.name || '');
  watchTip(TR('正在把视频传过去…'));
  watchSig({ a: 'watch', ev: 'open', fid: fid, name: file.name || '', size: file.size });
  /* 文件走已有的私聊分块通道，和普通发视频完全同一条路 */
  dmSendMedia('video', file, { fid: fid });
  watchWaitBlob(fid, function (url) {
    watchAttach(url);
    watchTip(TR('等对方接收完…'));
    /* 对方迟迟 ready 不了就自己先播，它到了再追——总比两个人一起干等好 */
    /* 只在「对面还没 ready」时兜底：对方一 ready 就把这个定时器撤了，
       否则九秒一到，会把人手动按下的暂停顶掉 */
    clearTimeout(WATCH.bootT);
    WATCH.bootT = setTimeout(function () {
      WATCH.bootT = null;
      if (!WATCH.on || !WATCH.host) return;
      if (watchVEl.src && watchVEl.paused) {
        watchTip('');
        watchPlay();
        watchStartTick();
      }
    }, 9000);
  });
}

function watchStartTick() {
  if (!WATCH.host) return;
  clearInterval(WATCH.tick);
  WATCH.tick = setInterval(function () {
    if (!WATCH.on || !WATCH.host) return;
    if (WATCH.dragging || WATCH.seeking) return;
    watchSig({
      a: 'watch', ev: 'tick', pos: watchVEl.currentTime || 0,
      playing: watchVEl.paused ? 0 : 1, dur: watchVEl.duration || 0
    });
  }, 2500);
}

function watchOnSig(from, sig) {
  var ev = sig && sig.ev;
  if (ev === 'open') {
    if (WATCH.on || CALL.st !== 'active') { watchSig({ a: 'watch', ev: 'close' }); return; }
    if (from !== CALL.uid) return;
    WATCH.peer = from;
    WATCH.host = false;
    WATCH.fid = sig.fid || '';
    watchMuteForPlayback();
    watchShow(sig.name || '');
    watchTip(TR('正在接收视频…'));
    watchWaitBlob(sig.fid, function (url) {
      watchAttach(url);
      watchTip('');
      watchSig({ a: 'watch', ev: 'ready' });
      /* 被叫侧没有自己的手势，自动播放多半会被拦，先交给"点一下" */
      watchPlay();
    });
    return;
  }
  if (!WATCH.on) return;
  if (ev === 'ready') {
    if (!WATCH.host) return;
    clearTimeout(WATCH.bootT); WATCH.bootT = null;
    watchTip('');
    watchPlay();
    watchStartTick();
    return;
  }
  if (ev === 'op') { watchApplyOp(sig); return; }
  if (ev === 'tick') { if (!WATCH.host) watchApplyTick(sig); return; }
  if (ev === 'buf') {
    WATCH.peerBuf = !!sig.on;
    if (sig.on) {
      /* 对面卡住了，我这边先停下等它：不然它一回来就要跳一大段 */
      WATCH.holdPlay = true;
      if (!watchVEl.paused) { try { watchVEl.pause(); } catch (e) {} }
      watchTip(TR('对方正在缓冲，稍等一下'));
      /* 两边同时卡的时候，"对方缓好了"这条消息谁都不会发——两人互相等着，
         画面就永远停在那儿。给一个三秒的自救：迟一点起步，最多跳一下，
         比死等强。 */
      clearTimeout(WATCH.holdT);
      WATCH.holdT = setTimeout(function () {
        if (!WATCH.on || !WATCH.holdPlay) return;
        WATCH.holdPlay = false;
        if (!WATCH.peerBuf) watchTip('');
        watchPlay();
      }, 3000);
    } else {
      clearTimeout(WATCH.holdT);
      if (!WATCH.selfBuf) watchTip('');
      if (WATCH.holdPlay) {
        WATCH.holdPlay = false;
        watchPlay();
      }
    }
    return;
  }
  if (ev === 'close') { watchClose(false); }
}

/* ---------- 事件 ---------- */

callWatchBtn.onclick = function () {
  if (WATCH.on) return watchClose(true);
  var inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'video/*';
  inp.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(inp);
  inp.onchange = function () {
    var f = inp.files && inp.files[0];
    inp.remove();
    if (f) watchStart(f);
  };
  inp.click();
};

watchPlayBtn.onclick = function () {
  if (!WATCH.on) return;
  if (watchVEl.paused) { watchPlay(); watchOp('play', watchVEl.currentTime); }
  else {
    try { watchVEl.pause(); } catch (e) {}
    watchVEl.playbackRate = 1;
    watchOp('pause', watchVEl.currentTime);
  }
  watchBar();
};

$('#watchClose').onclick = function () { watchClose(true); };
watchGateEl.onclick = function () {
  watchGateEl.hidden = true;
  watchPlay();
  if (WATCH.host) watchStartTick();
};

watchSeekEl.addEventListener('input', function () {
  if (!WATCH.on) return;
  WATCH.dragging = true;
  var dur = watchVEl.duration || 0;
  if (dur > 0) {
    var t = Number(watchSeekEl.value) / 1000 * dur;
    watchCurEl.textContent = watchFmt(t);
    /* 拖动时只在本地跟手，别每帧都 seek——那会把解码器拖死 */
    if (Date.now() - WATCH.lastDrag > 120) {
      WATCH.lastDrag = Date.now();
      try { watchVEl.currentTime = t; } catch (e) {}
    }
  }
});
function watchSeekDone() {
  if (!WATCH.on || !WATCH.dragging) return;
  WATCH.dragging = false;
  var dur = watchVEl.duration || 0;
  if (dur > 0) {
    var t = Number(watchSeekEl.value) / 1000 * dur;
    try { watchVEl.currentTime = t; } catch (e) {}
    watchOp('seek', t);
  }
  watchBar();
}
watchSeekEl.addEventListener('change', watchSeekDone);
watchSeekEl.addEventListener('pointerup', watchSeekDone);
watchSeekEl.addEventListener('touchend', watchSeekDone);

watchVEl.addEventListener('timeupdate', watchBar);
watchVEl.addEventListener('durationchange', watchBar);
watchVEl.addEventListener('loadedmetadata', function () { watchBar(); watchGateEl.hidden = true; });
watchVEl.addEventListener('play', watchBar);
watchVEl.addEventListener('pause', watchBar);
watchVEl.addEventListener('waiting', function () { if (WATCH.on) watchBuf(true); });
watchVEl.addEventListener('playing', function () { if (WATCH.on) watchBuf(false); });
/* canplay 在"暂停着但数据已经够"的时候也会触发，这一条是解开
   "两边同时卡、互相等对方"那条死路的钥匙 */
watchVEl.addEventListener('canplay', function () { if (WATCH.on) watchBuf(false); });
watchVEl.addEventListener('ended', function () {
  if (!WATCH.on) return;
  watchBar();
  /* 播完停住，不自动循环：一起看完就该是"看完了" */
  watchOp('pause', watchVEl.duration || 0);
});