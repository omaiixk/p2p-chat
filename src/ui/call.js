/* @module ui/call @deps - */
/* ================= 一对一音视频通话 =================
   信令走私聊那条端到端加密通道（t:'dm-sig'，解密后不落地、不进聊天记录），
   媒体走 Trystero 自带的 addStream 定向推流：不新建连接、不需要 SFU、不需要服务器。
   代价要认：没有 TURN 时对称 NAT 照样打不通，所以呼叫超时必须给人能看懂的解释，
   而不是一直"正在呼叫"。 */
var CALL = {
  st: 'idle',            /* idle | calling | ringing | active */
  uid: '', role: '', stream: null,
  muted: false, facing: 'user', since: 0, gotRemote: false,
  timer: null, tick: null
};
var callPaneEl = $('#callPane'), callRemoteEl = $('#callRemote'), callLocalEl = $('#callLocal'),
    callWaitEl = $('#callWait'), callStateEl = $('#callState'), callErrEl = $('#callErr'), callTimeEl = $('#callTime'),
    callWhoEl = $('#callWho'), callAvatarEl = $('#callAvatar'),
    callMuteBtn = $('#callMute'), callFlipBtn = $('#callFlip'),
    callAcceptBtn = $('#callAccept'), callHangTxt = $('#callHangTxt');

function callName(uid) {
  var nm = '';
  try { nm = (S.members && S.members.get(uid)) || ''; } catch (e) {}
  return nm || TR('对方');
}

function callUI() {
  var on = CALL.st !== 'idle';
  callPaneEl.classList.toggle('on', on);
  if (!on) {
    callErrEl.hidden = true;
    callErrEl.textContent = '';
    return;
  }
  var nm = callName(CALL.uid);
  callWhoEl.textContent = nm;
  callAvatarEl.textContent = nm.slice(0, 1);
  var ringing = CALL.st === 'ringing', active = CALL.st === 'active';
  callAcceptBtn.hidden = !ringing;
  callMuteBtn.hidden = !active;
  callFlipBtn.hidden = !active;
  callHangTxt.textContent = TR(active ? '挂断' : ringing ? '拒绝' : '取消');
  callStateEl.textContent = active ? TR('通话中') :
    ringing ? TR('邀请你视频通话') : TR('正在呼叫，等对方接听…');
  /* 只有真的拿到对方画面才撤掉等待层，否则一直显示状态，不留黑屏 */
  callWaitEl.hidden = active && CALL.gotRemote;
  callTimeEl.hidden = !active;
  callLocalEl.hidden = !CALL.stream;
  callLocalEl.style.transform = CALL.facing === 'user' ? 'scaleX(-1)' : '';
  $('#callTop').hidden = !active;
  $('#callTopWho').textContent = nm;
}

function callSig(uid, sig) {
  if (!uid) return;
  var send = function () {
    var payload = dmEncrypt(uid, JSON.stringify(sig));
    if (!payload) return Promise.resolve(false);
    return payload.then(function (p) {
      if (!p) return false;
      routeSend({ t: 'dm-sig', to: uid, iv: p.iv, ct: p.ct });
      return true;
    });
  };
  if (dmCipher(uid)) return send();
  return dmEnsureKey(uid).then(function (k) { return k ? send() : false; });
}

/* getUserMedia 失败的原因差别很大：用户点了拒绝、设备被别的程序占着、机器上
   压根没有摄像头、页面不是 https——以前一律报"没授权"，用户照着这个提示去改
   权限也改不好。按 e.name 分开说，让人知道下一步到底该干什么。 */
function callMediaHint(e) {
  var n = (e && e.name) || '';
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (n === 'UnsupportedContext') {
    return '这个浏览器不让网页用摄像头；如果地址栏是 http 开头的，换成 https 再来';
  }
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError') {
    return ios
      ? '摄像头/麦克风被拒绝了。到“设置 → Safari 浏览器 → 相机/麦克风”改成“询问”或“允许”，再刷新本页重试'
      : '摄像头/麦克风被拒绝了。点地址栏左边的权限图标改成“允许”，再刷新本页重试';
  }
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') {
    return '这台设备上没找到摄像头或麦克风';
  }
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') {
    return '摄像头/麦克风正被别的程序占用，关掉相机或其他视频通话再试';
  }
  if (n === 'OverconstrainedError') return '摄像头不支持需要的分辨率';
  if (n === 'SecurityError') return '页面不是安全连接（https），浏览器禁止访问摄像头';
  /* WebKit 源码：getUserMedia 抛 InvalidStateError 的唯一原因是 document 不是 fully active
     （页面还在后台/从 bfcache 恢复）。这不是权限问题，重试取流也没用。 */
  if (n === 'InvalidStateError') {
    return ios
      ? '页面还没完全回到前台。请先切回这个页面，再点接听；如果一直不行，下拉刷新后再试'
      : '页面状态异常，请刷新页面后重试';
  }
  return '打不开摄像头/麦克风：' + (n || (e && e.message) || '未知原因');
}

/* iOS 的媒体错误经常被 Safari 包装成一句含糊的 "error"。这里把错误名、原始信息
   和可操作提示同时留在通话页上，并打到控制台，避免用户只看到一闪而过的 toast。 */
function callFail(where, e) {
  var name = (e && e.name) || 'Error';
  var msg = (e && e.message) || '';
  var hint = callMediaHint(e);
  console.error('[call] ' + where, name, msg, e);
  callStateEl.textContent = hint;
  callErrEl.textContent = name + (msg ? ' · ' + msg : '');
  callErrEl.hidden = false;
  toast(hint + '（' + name + '）', 8000);
}

/* 呼叫/接听各自拿一次设备。iOS 要求 getUserMedia 在用户手势里发起，
   所以接听按钮直接调；主叫在点通话按钮时就先开好本地预览，再发邀请。 */
function callMedia() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    var err = new Error('unsupported');
    err.name = 'UnsupportedContext';
    return Promise.reject(err);
  }
  /* iOS Safari 对复合约束更挑：分辨率一写死，某些机型会直接 AbortError/OverconstrainedError。
     手机上只锁前后摄像头，其余交给系统默认；桌面端保留分辨率偏好。 */
  var videoConstraint = IS_IOS
    ? { facingMode: { ideal: CALL.facing } }
    : { facingMode: { ideal: CALL.facing }, width: { ideal: 640 }, height: { ideal: 360 } };
  return navigator.mediaDevices.getUserMedia({
    video: videoConstraint,
    audio: IS_IOS ? true : { echoCancellation: true, noiseSuppression: true }
  });
}

/* WebKit 源码(r251746)：getUserMedia 抛 InvalidStateError 的唯一原因是
   document is not fully active（页面还在后台 / 从 bfcache 恢复中）。
   这不是"媒体没就绪"，靠 setTimeout 干等重试没用——document 没激活时取几次都是这个错。
   requestAnimationFrame 只在页面可见且真正激活时才回调，是"document fully active"
   最可靠的信号。所以正确做法是：先等 rAF 确认页面活着，再取流；万一还是撞上
   InvalidStateError（恢复竞态），再等一次 rAF 取一次。iOS 上反复 getUserMedia 会让
   旧流失效(quickmeet#18)，所以最多两次，不做 3 连击。 */
function callWhenActive() {
  return new Promise(function (resolve) {
    var settled = false;
    function cleanup() {
      document.removeEventListener('visibilitychange', chk);
      window.removeEventListener('pageshow', chk);
    }
    /* 两帧 rAF：第一帧确保 document 激活、第二帧确保渲染稳定，再放行取流 */
    function fire() {
      if (settled) return;
      settled = true;
      cleanup();
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { resolve(); });
      });
    }
    function chk() {
      if (document.visibilityState === 'visible' && !document.hidden) fire();
    }
    document.addEventListener('visibilitychange', chk);
    window.addEventListener('pageshow', chk);
    chk();               /* 已在前台就立刻走 rAF，尽量保住用户手势 */
    setTimeout(fire, 2500); /* 兜底：rAF 一直不来也放行，让 getUserMedia 给出真实结果 */
  });
}

function callMediaRetry() {
  return callWhenActive().then(function () {
    return callMedia();
  }).catch(function (e) {
    var n = (e && e.name) || '';
    /* 只有 document 激活竞态导致的 InvalidStateError 值得再等一次；
       权限拒绝/没设备/不支持重试也没用，交给 callFail 说人话 */
    if (n !== 'InvalidStateError' || CALL.st === 'idle') throw e;
    console.warn('[call] document 恢复竞态导致 InvalidStateError，等页面完全激活后再取一次');
    return callWhenActive().then(function () { return callMedia(); });
  });
}

function callPush() {
  if (!CALL.stream || !CALL.uid || !S.room || !S.room.addStream) return Promise.resolve(false);
  try {
    return Promise.resolve(S.room.addStream(CALL.stream, [CALL.uid]))
      .then(function () { return true; })
      .catch(function (e) { console.warn('[call] 推流失败', e && e.message); return false; });
  } catch (e) { console.warn('[call] 推流异常', e && e.message); return Promise.resolve(false); }
}

function callActive() {
  CALL.st = 'active';
  CALL.since = Date.now();
  clearInterval(CALL.tick);
  CALL.tick = setInterval(function () {
    var sec = Math.max(0, Math.floor((Date.now() - CALL.since) / 1000));
    var txt = Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
    callTimeEl.textContent = txt;
    $('#callTopTime').textContent = txt;
  }, 1000);
  callUI();
}

function callStart() {
  var uid = DM.cur;
  if (!uid || CALL.st !== 'idle') return;
  if (!S.room || !S.room.addStream) return toast(TR('当前浏览器不支持通话'));
  CALL.uid = uid; CALL.role = 'caller'; CALL.st = 'calling'; CALL.gotRemote = false;
  CALL.muted = false; CALL.facing = 'user';
  callUI();
  callMediaRetry().then(function (st) {
    CALL.stream = st;
    callLocalEl.srcObject = st;
    callUI();
    return callSig(uid, { a: 'invite', kind: 'video' });
  }).then(function (ok) {
    if (ok === false) { toast(TR('对方可能不在线，呼叫没发出去')); callEnd('', false); return; }
    clearTimeout(CALL.timer);
    /* 45 秒没接就放弃。这个时长是有意的：够对方看到通知，又不至于让人干等。 */
    CALL.timer = setTimeout(function () {
      if (CALL.st === 'calling') { toast(TR('对方没有接听')); callEnd('', true); }
    }, 45000);
  }).catch(function (e) {
    callFail('主叫取设备失败', e);
    callEnd('', false);
  });
}

function callAccept() {
  if (CALL.st !== 'ringing' || CALL.accepting) return;
  CALL.accepting = true;   /* 取设备可能要重试几百毫秒，期间连点只算一次 */
  callMediaRetry().then(function (st) {
    CALL.accepting = false;
    if (CALL.st !== 'ringing') { /* 等待期间被挂断/切后台：设备别留着 */
      try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      return false;
    }
    CALL.stream = st;
    callLocalEl.srcObject = st;
    return callPush();
  }).then(function (ok) {
    if (ok === false || CALL.st !== 'ringing') return;
    callSig(CALL.uid, { a: 'accept' });
    clearTimeout(CALL.timer);
    callActive();
    /* 媒体迟迟不到，多半是 NAT 打不通，别让人对着黑屏等 */
    CALL.timer = setTimeout(function () {
      if (CALL.st === 'active' && !CALL.gotRemote) {
        callStateEl.textContent = TR('还没连上对方的画面，可能是网络受限（需要 TURN）');
        callWaitEl.hidden = false;
      }
    }, 12000);
  }).catch(function (e) {
    CALL.accepting = false;
    callFail('被叫取设备失败', e);
    callEnd('', true);
  });
}

function callEnd(note, notify) {
  var uid = CALL.uid, had = CALL.st, role = CALL.role,
      dur = CALL.since ? Math.floor((Date.now() - CALL.since) / 1000) : 0;
  if (notify && uid) callSig(uid, { a: 'hangup' });
  clearTimeout(CALL.timer); clearInterval(CALL.tick);
  CALL.timer = null; CALL.tick = null;
  if (CALL.stream) {
    try { if (S.room && S.room.removeStream && uid) S.room.removeStream(CALL.stream, [uid]); } catch (e) {}
    try { CALL.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
  }
  CALL.stream = null;
  callLocalEl.srcObject = null; callRemoteEl.srcObject = null;
  CALL.st = 'idle'; CALL.uid = ''; CALL.role = ''; CALL.since = 0; CALL.gotRemote = false;
  CALL.muted = false; CALL.accepting = false;
  callMuteBtn.classList.remove('off');
  callUI();
  callPaneEl.classList.remove('on');
  /* 通话记录留在私聊线程里，只在本机，不存视频 */
  if (had === 'active' && dur > 0 && uid) {
    dmAppend(uid, { dir: role === 'caller' ? 'out' : 'in', ts: Date.now(),
      text: TR('视频通话') + ' · ' + Math.floor(dur / 60) + ':' + ('0' + (dur % 60)).slice(-2) });
  }
  if (note) toast(note);
}

function callOnSig(d, tries) {
  if (d.to !== S.myId || !d.from) return;
  tries = tries || 0;
  dmDecrypt(d.from, d.iv, d.ct).then(function (pt) {
    if (!pt) {
      /* 密钥还在路上：和私聊文本同一套补救 */
      if (tries > 1) return;
      dmEnsureKey(d.from).then(function (k) {
        if (k) callOnSig(d, tries + 1);
        else if (tries === 0) setTimeout(function () { callOnSig(d, 1); }, 400);
      });
      return;
    }
    var sig;
    try { sig = JSON.parse(pt.text || '{}'); } catch (e) { return; }
    var from = d.from, a = sig.a;
    if (a === 'invite') {
      if (CALL.st !== 'idle') { callSig(from, { a: 'busy' }); return; }
      CALL.st = 'ringing'; CALL.uid = from; CALL.role = 'callee'; CALL.gotRemote = false;
      CALL.muted = false; CALL.facing = 'user';
      dmOpen(from);
      callUI();
      buzz([60, 80, 60]);
      clearTimeout(CALL.timer);
      CALL.timer = setTimeout(function () {
        if (CALL.st === 'ringing') callEnd('', true);
      }, 45000);
    } else if (a === 'accept') {
      if (CALL.st !== 'calling' || CALL.uid !== from) return;
      clearTimeout(CALL.timer);
      callPush().then(function () { callActive(); });
      CALL.timer = setTimeout(function () {
        if (CALL.st === 'active' && !CALL.gotRemote) {
          callStateEl.textContent = TR('还没连上对方的画面，可能是网络受限（需要 TURN）');
          callWaitEl.hidden = false;
        }
      }, 12000);
    } else if (a === 'busy') {
      if (CALL.uid !== from) return;
      callEnd(TR('对方正在通话中'), false);
    } else if (a === 'hangup') {
      if (CALL.uid !== from) return;
      callEnd(TR(CALL.st === 'ringing' ? '对方已取消' : '对方已挂断'), false);
    }
  });
}

/* 对方的流：只收当前通话对象的，别把这个房间里别人的流挂上来 */
function callBindRoom() {
  if (!S.room || !S.room.onPeerStream) return;
  /* 房主交接会重建 room，监听要跟着重挂，否则换过房主之后通话再也收不到画面 */
  if (CALL.boundRoom === S.room) return;
  CALL.boundRoom = S.room;
  /* 注意：Trystero 的 peer 回调给的是 {peerId, userId} 对象，不是字符串。
     拿对象直接去和 uid 比较会永远不等，表现就是"推流成功却永远黑屏"。 */
  var pidOf = function (c) { return (c && typeof c === 'object') ? (c.userId || c.peerId) : c; };
  S.room.onPeerLeave(function (c) {
    if (CALL.st !== 'idle' && pidOf(c) === CALL.uid) callEnd(TR('对方已离开'), false);
  });
  S.room.onPeerStream(function (stream, c) {
    var pid = pidOf(c);
    if (CALL.st === 'idle' || pid !== CALL.uid) return;
    CALL.remote = stream;
    callRemoteEl.srcObject = stream;
    CALL.gotRemote = true;
    var pr = callRemoteEl.play();
    if (pr && pr.catch) pr.catch(function (e) {
      console.warn('[call] 对方画面自动播放被拦', e && e.name, e && e.message);
      callErrEl.textContent = TR('已收到对方画面，点一下画面继续播放');
      callErrEl.hidden = false;
    });
    callUI();
  });
}

/* iOS 偶尔会拦住带声音的自动播放；用户主动点一下画面即可恢复。 */
callRemoteEl.addEventListener('click', function () {
  if (!CALL.gotRemote || !callRemoteEl.srcObject) return;
  var pr = callRemoteEl.play();
  if (pr && pr.then) pr.then(function () { callErrEl.hidden = true; });
  if (pr && pr.catch) pr.catch(function (e) {
    callErrEl.textContent = (e && e.name ? e.name + ' · ' : '') + (e && e.message || TR('无法播放对方画面'));
    callErrEl.hidden = false;
  });
});

$('#dmCall').onclick = function () { callBindRoom(); callStart(); };
$('#callAccept').onclick = function () { callBindRoom(); callAccept(); };
$('#callHang').onclick = function () { callEnd('', true); };
callMuteBtn.onclick = function () {
  if (!CALL.stream) return;
  CALL.muted = !CALL.muted;
  CALL.stream.getAudioTracks().forEach(function (t) { t.enabled = !CALL.muted; });
  callMuteBtn.classList.toggle('off', CALL.muted);
  callMuteBtn.querySelector('span[data-dyn]').textContent = TR(CALL.muted ? '已静音' : '静音');
};
callFlipBtn.onclick = function () {
  if (!CALL.stream) return;
  CALL.facing = CALL.facing === 'user' ? 'environment' : 'user';
  var old = CALL.stream;
  callMediaRetry().then(function (st) {
    CALL.stream = st;
    callLocalEl.srcObject = st;
    callLocalEl.style.transform = CALL.facing === 'user' ? 'scaleX(-1)' : '';
    try { old.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    /* 换流而不是 replaceTrack：Trystero 的 replaceTrack 要逐条连接找 sender，
       换流走它自己的 removeStream/addStream 更稳，代价是对方闪一下重新加载。 */
    if (S.room && S.room.removeStream) { try { S.room.removeStream(old, [CALL.uid]); } catch (e) {} }
    return callPush();
  }).catch(function () { toast(TR('切换摄像头失败')); });
};

/* 切后台自动挂断：页面不可见时摄像头还开着既是隐私问题也费电 */
document.addEventListener('visibilitychange', function () {
  if (document.hidden && CALL.st !== 'idle') callEnd('', true);
});
/* 离开房间 / 对方掉线，通话随之结束 */
window.addEventListener('beforeunload', function () { if (CALL.st !== 'idle') callEnd('', true); });

dmBarEl.onclick = function () { dmOpen(dmBarEl.dataset.uid || DM.cur); };
$('#dmSwap').onclick = dmSwitchOpen;
$('#dmSwMask').onclick = dmSwitchClose;
$('#dmBack').onclick = dmClose;
$('#dmSend').onclick = dmSendText;
dmInputEl.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); dmSendText(); }
});
/* 自动高度和发送键亮暗现在由 CX_D（ui/composer）统一管，这里不再各写一份 */
window.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  /* 私聊里点开的图还盖在上面：Esc 先关图，别把整个会话一起关掉 */
  if ($('#preview').classList.contains('on')) { pvClose(); return; }
  if (!dmSwitchEl.hidden) { dmSwitchClose(); return; }   /* 先关列表，再关面板 */
  if (DM.cur) dmClose();
});

/* 换房间时把私聊状态整个清掉：它属于"这个房间里的这个人" */
function dmReset() {
  DM.pair.clear(); DM.thread.clear(); DM.unread.clear(); DM.wait.clear(); DM.cur = '';
  DM.known.clear();
  DM.inc.clear(); DM.draft.clear();
  DM.blobs.forEach(function (v) { if (v && v.url) URL.revokeObjectURL(v.url); });
  DM.blobs.clear();
  if (dmPaneEl) { dmPaneEl.classList.remove('on'); dmPaneEl.hidden = true; }
  if (dmBarEl) dmBarEl.hidden = true;
  if (dmSwitchEl) dmSwitchEl.hidden = true;
  dmStatStop();
  dmTraySet(false);
  REC_D.abort();
}

/* 换房间用整页重载：连接、成员、媒体缓存、列表 DOM 一次性归零，
   比在单例状态机上一个字段一个字段地清更不容易漏。切过去之后靠 sessionStorage
   里的 autojn 标记直接进房，不用再点一次"进入房间"。 */
function enterRoomByReload(code) {
  SS.set('p2pcn.autojn', code);
  location.replace(location.origin + location.pathname + '?r=' + code);
}

/* 大厅里收到的私聊邀请：一张能点的卡，而不是一串要手动抄的房号 */
function inviteCard(code) {
  var w = document.createElement('div');
  w.className = 'invcard';
  var b = document.createElement('b');
  b.textContent = TR('私聊房间') + ' ' + code;
  var i = document.createElement('i');
  i.textContent = TR('点下面的按钮进房，会离开当前房间');
  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'invgo'; btn.textContent = TR('进这个房间');
  btn.onclick = function () {
    if (!confirm(TR('进入这间私聊房？会离开当前的房间。'))) return;
    enterRoomByReload(code);
  };
  w.appendChild(b); w.appendChild(i); w.appendChild(btn);
  return w;
}

function placeholderBubble(o) {
  var el = bubble(o.from, o.ts, o.mid);
  el.dataset.fid = o.fid;
  var label = { image: TR('图片'), video: TR('视频'), voice: TR('语音'), flash: TR('闪照') }[o.kind] || TR('文件');
  var ico = { image: 'image', video: 'video', voice: 'mic', flash: 'lock' }[o.kind] || 'image';
  var body = el.querySelector('.body');
  body.innerHTML = '<div class="ph">' +
    '<div class="row">' + ic(ico) + '<span>' + esc(label) + TR(' 传输中</span><b>0%</b></div>') +
    '<i class="track"><u></u></i></div>';
  regMsg(o.mid, el, o.from, o.ts, o.kind, o.fid);
  return el;
}

/* 统一登记消息，撤回时按 mid 定位 */
function regMsg(mid, el, owner, ts, kind, fid) {
  var rec = S.msgs.get(mid) || {};
  rec.el = el; rec.owner = owner; rec.ts = ts; rec.kind = kind; rec.fid = fid || null;
  rec.gen = termOf(ts || 0);
  S.msgs.set(mid, rec);
}

function setProgress(el, pct) {
  var b = el.querySelector('.ph b');
  if (b) b.textContent = Math.round(pct * 100) + '%';
  var u = el.querySelector('.ph .track u');
  if (u) u.style.width = Math.round(pct * 100) + '%';
}

function setFail(el, msg) {
  if (!el) return;
  var ph = el.querySelector('.ph');
  if (!ph) return;
  ph.classList.add('err');
  ph.innerHTML = '<span>' + esc(msg) + '</span>';
}