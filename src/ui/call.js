/* @module ui/call @deps - */
/* ================= 一对一音视频通话 =================
   信令走私聊那条端到端加密通道（t:'dm-sig'，解密后不落地、不进聊天记录），
   媒体走 Trystero 自带的 addStream 定向推流：不新建连接、不需要 SFU、不需要服务器。
   代价要认：没有 TURN 时对称 NAT 照样打不通，所以呼叫超时必须给人能看懂的解释，
   而不是一直"正在呼叫"。 */
var CALL = {
  st: 'idle',            /* idle | calling | ringing | active */
  uid: '', role: '', stream: null,
  muted: false, camOff: false, facing: 'user', since: 0, gotRemote: false, flipping: false,
  peerMuted: false, peerCamOff: false,   /* 对方报过来的状态，只用来画 UI */
  /* 默认打码：blurOn 是"我这一路发出去的是糊的"；blurMine / blurPeer 是两边各自的"我要看清"意向，
     两个都点了才真的换轨。任何一方撤回，画面立刻回到糊。 */
  blurOn: true, blurMine: false, blurPeer: false,
  blurTrack: null, blurStop: null, blurPause: null, blurResume: null, blurSrcEl: null,
  pushed: null,          /* 真正交给 Trystero 的流，可能含 canvas 轨；removeStream 要用它 */
  /* 设备降级标记：noCam 时整通电话只有声音，noMic 时只有画面。
     两者都来自"音视频分开请求"，任一设备坏掉不该让整通电话打不出去 */
  noCam: false, noMic: false, camSeen: 0, camNames: [],
  timer: null, tick: null
};
var callPaneEl = $('#callPane'), callRemoteEl = $('#callRemote'), callLocalEl = $('#callLocal'),
    callWaitEl = $('#callWait'), callStateEl = $('#callState'), callErrEl = $('#callErr'), callTimeEl = $('#callTime'),
    callWhoEl = $('#callWho'), callAvatarEl = $('#callAvatar'),
    callMuteBtn = $('#callMute'), callCamBtn = $('#callCam'), callBlurBtn = $('#callBlur'), callFlipBtn = $('#callFlip'),
    callAcceptBtn = $('#callAccept'), callHangTxt = $('#callHangTxt'),
    callSelfOffEl = $('#callSelfOff'), callRemoteOffEl = $('#callRemoteOff'),
    callBlurTipEl = $('#callBlurTip'),
    callRemAvEl = $('#callRemAv'), callPeerFlagEl = $('#callPeerFlag');

/* 按钮的图标和字跟着状态走，别在 onclick 里各写一份——挂断后忘了复位，
   下次通话就会带着上一轮的"已静音"字样进場。 */
function callBtnIcon(btn, id) {
  var u = btn.querySelector('use');
  if (!u) return;
  u.setAttribute('href', id);
  /* 老 WebKit 只认 xlink:href，两个都写一遍不冲突 */
  try { u.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', id); } catch (e) {}
}
function callBtnText(btn, txt) {
  var s = btn.querySelector('span[data-dyn]');
  if (s) s.textContent = TR(txt);
}
function callPaintBtns() {
  callMuteBtn.classList.toggle('off', CALL.muted);
  callBtnIcon(callMuteBtn, CALL.muted ? '#i-mic-off' : '#i-mic');
  callBtnText(callMuteBtn, CALL.muted ? '已静音' : '静音');
  callCamBtn.classList.toggle('off', CALL.camOff);
  callBtnIcon(callCamBtn, CALL.camOff ? '#i-video-off' : '#i-video');
  callBtnText(callCamBtn, CALL.noCam ? '无摄像头' : (CALL.camOff ? '已关闭' : '摄像头'));
  /* 打码按钮：糊着的时候是"看清"，点过还没等到对方就写"等对方"，
     已经清晰了就是"模糊"（按一下重新糊上） */
  callBlurBtn.classList.toggle('off', !CALL.blurOn);
  callBtnIcon(callBlurBtn, CALL.blurOn ? '#i-mosaic' : '#i-video');
  callBtnText(callBlurBtn, !CALL.blurOn ? '模糊' : (CALL.blurMine ? '等对方' : '看清'));
}

function callName(uid) {
  var nm = '';
  try { nm = (S.members && S.members.get(uid)) || ''; } catch (e) {}
  return nm || TR('对方');
}

function callUI() {
  var on = CALL.st !== 'idle';
  callPaneEl.classList.toggle('on', on);
  /* 先把三个状态件全收起来，再按当前状态逐个开——省得每条分支都记得复位 */
  callPaintBtns();
  callSelfOffEl.hidden = true;
  callRemoteOffEl.hidden = true;
  callPeerFlagEl.hidden = true;
  callBlurTipEl.hidden = true;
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
  callCamBtn.hidden = !active;
  /* 摄像头关着的时候画面本来就是黑的，打码这件事没有意义，按钮一起收掉 */
  callBlurBtn.hidden = !(active && !CALL.camOff);
  callFlipBtn.hidden = !active || CALL.noCam;
  callHangTxt.textContent = TR(active ? '挂断' : ringing ? '拒绝' : '取消');
  callStateEl.textContent = active
    ? TR(CALL.noCam ? '语音通话中 · 没有可用摄像头' : '通话中')
    : ringing ? TR('邀请你视频通话') : TR('正在呼叫，等对方接听…');
  /* 只有真的拿到对方画面才撤掉等待层，否则一直显示状态，不留黑屏 */
  callWaitEl.hidden = active && CALL.gotRemote;
  callTimeEl.hidden = !active;
  /* 打码提示只盖真正的画面：得等到对方画面、得还糊着、摄像头得开着 */
  var blurTip = active && CALL.gotRemote && CALL.blurOn && !CALL.camOff;
  callBlurTipEl.hidden = !blurTip;
  if (blurTip) {
    var bspan = callBlurTipEl.querySelector('span');
    if (bspan) bspan.textContent = TR(CALL.blurMine ? '等对方也点看清' : '画面已模糊 · 点一下看清');
  }
  /* 自己关了摄像头：小窗换成牌子，别留一块证明不了任何事的黑 */
  callLocalEl.hidden = !CALL.stream || CALL.camOff;
  callSelfOffEl.hidden = !(CALL.stream && CALL.camOff);
  callLocalEl.style.transform = CALL.facing === 'user' ? 'scaleX(-1)' : '';
  /* 对方关了摄像头：整块画面换成身份牌。要等真有流才换，
     否则会和"还没连上画面"的等待层抢同一块地方 */
  var peerOff = active && CALL.gotRemote && CALL.peerCamOff;
  if (peerOff) {
    callRemAvEl.textContent = nm.slice(0, 1);
    callRemAvEl.style.background = '';
  }
  callRemoteOffEl.hidden = !peerOff;
  /* 静音只挂角标：画面还在，用遮挡表达"听不见"是过重的信号 */
  callPeerFlagEl.hidden = !(active && CALL.peerMuted);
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
    /* 装过直播伴侣 / OBS / Voicemeeter 的机器上，枚举出一堆虚拟摄像头是常态，
       它们没在推流时一律打不开，而它们又常常排在设备列表前面。 */
    if (CALL.camSeen > 1) {
      return '摄像头可能被直播伴侣、OBS 或其他视频通话占着，关掉它们再试';
    }
    return '摄像头/麦克风正被别的程序占用，关掉相机或其他视频通话再试';
  }
  if (n === 'OverconstrainedError') return '摄像头不支持需要的分辨率';
  if (n === 'SecurityError') return '页面不是安全连接（https），浏览器禁止访问摄像头';
  if (n === 'Aborted') return '通话已经结束了';
  /* 这个错名的真实来源有两类：一是页面刚从后台恢复，二是音频会话停在 playback
     （以前全局钉过的那一档）。前者等一下就过，后者现在已经由 audioSessionType 主动切开，
     所以这里只留一句"再点一次"，不让人去翻设置。 */
  if (n === 'InvalidStateError') {
    return ios
      ? '系统的音频通道没放开，再点一次就好；连续失败就下拉刷新页面'
      : '音频通道被占用，请稍等一秒再点一次';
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
   所以接听按钮直接调；主叫在点通话按钮时就先开好本地预览，再发邀请。

   刻意**不用**一次 getUserMedia({video, audio})：那是个原子操作，麦克风和摄像头
   任一坏掉整个请求就 reject，而且报出来的原因常常指错——音频设备的问题也会被说成
   "Could not start video source"。装过 Voicemeeter、直播伴侣、OBS 的机器上特别常见
   （它们注册一堆虚拟声卡/虚拟摄像头，默认设备很可能正好是打不开的那个）。
   所以拆开：先视频、再音频，各自失败各自兜。 */
function callVideoTry(constraint) {
  return navigator.mediaDevices.getUserMedia({ video: constraint, audio: false });
}

/* 桌面端常有好几个 videoinput，排在前面的可能是虚拟摄像头（Webcast Idol 之类），
   而虚拟摄像头在宿主程序没推流时一律 NotReadableError。按默认试一次不行，就把枚举
   出来的设备挨个试——默认那个坏掉不等于全都不行。
   iOS 不这么做：只有一个摄像头，换 deviceId 反而容易触发重协商。 */
function callVideo() {
  var base = IS_IOS
    ? { facingMode: { ideal: CALL.facing } }
    : { facingMode: { ideal: CALL.facing }, width: { ideal: 640 }, height: { ideal: 360 } };
  return callVideoTry(base).catch(function (e0) {
    var denied = e0 && (e0.name === 'NotAllowedError' || e0.name === 'PermissionDeniedError');
    if (denied || IS_IOS || !navigator.mediaDevices.enumerateDevices) throw e0;
    return navigator.mediaDevices.enumerateDevices().then(function (list) {
      var cams = list.filter(function (d) { return d.kind === 'videoinput' && d.deviceId; });
      CALL.camSeen = cams.length;
      CALL.camNames = cams.map(function (d, i) { return d.label || ('摄像头 ' + (i + 1)); });
      if (!cams.length) throw e0;
      var i = 0;
      function next() {
        if (i >= cams.length) throw e0;
        var d = cams[i++];
        return callVideoTry({ deviceId: { exact: d.deviceId } }).catch(function (e1) {
          if (e1 && (e1.name === 'NotAllowedError' || e1.name === 'PermissionDeniedError')) throw e1;
          return next();
        });
      }
      return next();
    });
  });
}

function callAudioTry() {
  return navigator.mediaDevices.getUserMedia({
    audio: IS_IOS ? true : { echoCancellation: true, noiseSuppression: true }
  });
}

function callMedia() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    var err = new Error('unsupported');
    err.name = 'UnsupportedContext';
    return Promise.reject(err);
  }
  /* 先把音频会话切到"可录音"：如果是 playback 残留（播过语音、或旧版本全局钉死过），
     下面这行会直接抛 InvalidStateError，重试多少次都一样 */
  if (typeof audioSessionType === 'function') audioSessionType('play-and-record');
  CALL.noCam = false; CALL.noMic = false; CALL.camSeen = 0; CALL.camNames = [];
  return callVideo().then(function (vs) {
    return callAudioTry().catch(function (e) {
      /* 麦克风打不开不该拖垮整通电话：对方说话我还是看得见 */
      CALL.noMic = true;
      console.warn('[call] 拿不到麦克风，按只看画面继续', e && e.name);
      return null;
    }).then(function (as) {
      var tracks = vs.getVideoTracks().slice();
      var src = (as && as.getAudioTracks().length) ? as : vs;
      src.getAudioTracks().forEach(function (t) { tracks.push(t); });
      return new MediaStream(tracks);
    });
  }, function (ve) {
    /* 摄像头全军覆没：只要还有麦克风就退成语音通话，别把人挡在门外 */
    return callAudioTry().then(function (as) {
      CALL.noCam = true;
      CALL.camOff = true;
      console.warn('[call] 没有可用摄像头，降级为语音通话', ve && ve.name, CALL.camNames);
      return as;
    }, function () { throw ve; });
  });
}

/* iOS 取设备的真实难点：从别的 App / 后台切回 Safari 的那一小段，WebKit 的 Page 还在
   suspended，这期间 getUserMedia 一律抛 InvalidStateError（没有 message，与权限无关）。
   麻烦在于这个阶段 rAF 也不回调——所以"先等两帧再取流"在真正的恢复竞态里等于空转，
   而固定 2.5s 的兜底又必然撞在还没恢复的时刻上；两次尝试甚至只隔 30 毫秒，等于没重试。

   实测这段过渡是几百毫秒量级，所以改成时间退避：0 / 350 / 900ms 各试一次，总耗时
   1.25s 以内，用户感知不到卡顿。只有 InvalidStateError 值得重试——权限拒绝、没设备、
   设备被占用试几次都是同样的结果，直接交给 callFail 说人话。 */
function callMediaRetry() {
  var waits = [0, 350, 900];
  var i = 0;
  function attempt() {
    if (CALL.st === 'idle') {
      var abort = new Error('通话已结束');
      abort.name = 'Aborted';
      return Promise.reject(abort);
    }
    return callMedia().catch(function (e) {
      if ((e && e.name) !== 'InvalidStateError') throw e;
      i++;
      if (i >= waits.length) throw e;
      var w = waits[i];
      console.warn('[call] 页面还在从后台恢复，' + w + 'ms 后重试取流');
      return new Promise(function (r) { setTimeout(r, w); }).then(attempt);
    });
  }
  return attempt();
}

/* ================= 默认打码 =================
   要点：糊的是"发出去的那条流"，不是本地盖一层 CSS——盖 CSS 对方拿到的还是原画。
   所以必须在编码前换掉画面：隐藏 video + canvas 重新出帧，再把这条 canvas 轨推给对方。
   不用 ctx.filter='blur()'：Safari 的 CanvasRenderingContext2D.filter 长期不支持，
   写了也是静默失效、画出来照样清楚。用"缩到很小再放大"的马赛克，纯 drawImage 缩放，
   全平台一致。两边都点"看清"才 replaceTrack 换回摄像头原轨，清晰态零额外开销。 */
var BLUR_BLOCK = 18;   /* 每格约 1/18 画面宽：640 宽下 35px 一格，认得出轮廓、认不出细节 */
var BLUR_FPS = 12;     /* 糊的画面不需要 30 帧，手机上是实打实的电费和温度 */

function callBlurMake() {
  if (!CALL.stream) return null;
  if (CALL.blurTrack) return CALL.blurTrack;
  var src = CALL.stream.getVideoTracks()[0];
  if (!src) return null;
  var set = {};
  try { set = src.getSettings ? src.getSettings() : {}; } catch (e) {}
  var W = Math.round(set.width || 480), H = Math.round(set.height || 360);
  /* 画布尽量跟源同尺寸：replaceTrack 换到尺寸不同的轨道，Safari 可能重协商甚至黑一帧。
     上限压到 720p——手机前置一般也就这个数，再大只是多烧 GPU。 */
  if (W > 1280) { H = Math.round(H * 1280 / W); W = 1280; }
  if (H > 720) { W = Math.round(W * 720 / H); H = 720; }
  W = Math.max(160, W); H = Math.max(120, H);

  var v = document.createElement('video');
  v.muted = true; v.autoplay = true; v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.srcObject = new MediaStream([src]);

  var c = document.createElement('canvas');
  c.width = W; c.height = H;
  var ctx = c.getContext('2d');
  var sw = Math.max(8, Math.round(W / BLUR_BLOCK)), sh = Math.max(8, Math.round(H / BLUR_BLOCK));
  var small = document.createElement('canvas');
  small.width = sw; small.height = sh;
  var sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingEnabled = false;   /* 放大时保持块状，别糊成一片 */

  var raf = 0, dead = false, last = 0;
  function draw() {
    if (v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;
    /* cover 裁切：主画面和小窗都是 object-fit:cover，这里跟着来，避免拉伸 */
    var vw = v.videoWidth, vh = v.videoHeight;
    var ratio = Math.max(W / vw, H / vh);
    var dw = vw * ratio, dh = vh * ratio;
    sctx.drawImage(v, 0, 0, vw, vh, 0, 0, sw, sh);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(small, 0, 0, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  function loop(ts) {
    if (dead) return;
    raf = requestAnimationFrame(loop);
    if (ts - last < 1000 / BLUR_FPS - 2) return;
    last = ts;
    draw();
  }
  var track;
  try { track = c.captureStream(BLUR_FPS).getVideoTracks()[0]; }
  catch (e) { console.warn('[call] captureStream 失败', e && e.message); return null; }
  if (!track) return null;

  var play = v.play();
  if (play && play.catch) play.catch(function (e) { console.warn('[call] 打码源播放被拦', e && e.name); });
  raf = requestAnimationFrame(loop);

  CALL.blurSrcEl = v;
  CALL.blurTrack = track;
  CALL.blurPause = function () { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  CALL.blurResume = function () { if (!dead && !raf) raf = requestAnimationFrame(loop); };
  CALL.blurStop = function () {
    dead = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    try { v.pause(); v.srcObject = null; } catch (e) {}
  };
  return track;
}

/* 只管资源，不动 blurOn / blurMine / blurPeer——翻转摄像头要把旧源扔掉，但状态得留着 */
function callBlurDispose() {
  if (CALL.blurStop) { try { CALL.blurStop(); } catch (e) {} }
  if (CALL.blurTrack) { try { CALL.blurTrack.stop(); } catch (e) {} }
  CALL.blurStop = null; CALL.blurTrack = null; CALL.blurSrcEl = null;
  CALL.blurPause = null; CALL.blurResume = null;
}

/* 实际推出去的流：糊着就换成 canvas 轨，音频原样带上 */
function callOutStream() {
  if (!CALL.blurOn) return CALL.stream;
  var bt = callBlurMake();
  if (!bt) return CALL.stream;   /* 建不出来就退化成清晰，宁可没打码也别黑屏 */
  var tracks = [bt];
  CALL.stream.getAudioTracks().forEach(function (t) { tracks.push(t); });
  return new MediaStream(tracks);
}

/* 本地小窗跟着走：自己看到的就是对方看到的，免得"我这儿明明很清楚"的错觉 */
function callLocalPaint() {
  if (!CALL.stream) { callLocalEl.srcObject = null; return; }
  if (CALL.blurOn && CALL.blurTrack) {
    var cur = callLocalEl.srcObject;
    if (!cur || cur.getVideoTracks()[0] !== CALL.blurTrack) {
      callLocalEl.srcObject = new MediaStream([CALL.blurTrack]);
    }
  } else if (callLocalEl.srcObject !== CALL.stream) {
    callLocalEl.srcObject = CALL.stream;
  }
}

function callPush() {
  if (!CALL.stream || !CALL.uid || !S.room || !S.room.addStream) return Promise.resolve(false);
  var out = callOutStream();
  CALL.pushed = out;
  callLocalPaint();
  try {
    return Promise.resolve(S.room.addStream(out, [CALL.uid]))
      .then(function () { return true; })
      .catch(function (e) { console.warn('[call] 推流失败', e && e.message); return false; });
  } catch (e) { console.warn('[call] 推流异常', e && e.message); return Promise.resolve(false); }
}

/* 双方都点"看清"才换轨。换的是 sender 上的轨道：不重协商、不加第二路，
   带宽始终只有一路视频。 */
function callBlurApply() {
  if (CALL.st !== 'active' || !CALL.uid || !CALL.stream) return;
  var cam = CALL.stream.getVideoTracks()[0];
  if (!cam) return;
  var nextBlur = !(CALL.blurMine && CALL.blurPeer);
  if (nextBlur === CALL.blurOn) return;
  if (!S.room || !S.room.replaceTrack) return;   /* 没这个口子就保持现状，别把画面搞没 */
  var from, to;
  if (nextBlur) {
    var bt = callBlurMake();
    if (!bt) return;
    from = cam; to = bt;
  } else {
    if (!CALL.blurTrack) { CALL.blurOn = false; callLocalPaint(); callUI(); return; }
    from = CALL.blurTrack; to = cam;
  }
  try {
    var r = S.room.replaceTrack(from, to, { target: [CALL.uid] });
    if (r && r.catch) r.catch(function (e) { console.warn('[call] 换轨失败', e && e.message); });
  } catch (e) { console.warn('[call] 换轨异常', e && e.message); return; }
  CALL.blurOn = nextBlur;
  /* 清晰态把逐帧循环停掉、模糊态再叫起来——这是这个功能省电的关键 */
  if (nextBlur) { if (CALL.blurResume) CALL.blurResume(); }
  else { if (CALL.blurPause) CALL.blurPause(); }
  callLocalPaint();
  callUI();
}

function callBlurToggle() {
  if (CALL.st !== 'active' || CALL.camOff) return;
  if (CALL.blurOn) {
    /* 糊着：第一次是"我要看清"，再点一次撤回请求，免得按了没反应让人以为坏了 */
    CALL.blurMine = !CALL.blurMine;
  } else {
    /* 已经清晰：按一下是"重新糊上"，同时作废对方的同意 */
    CALL.blurMine = false;
    CALL.blurPeer = false;
  }
  callSig(CALL.uid, { a: 'blur', clear: CALL.blurMine });
  callBlurApply();
  callUI();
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
  /* 接通后互报一次媒体状态：两边都发、都收，先关摄像头再接通的情况也能对上。
     之后只在切换时发差量，丢一条不要紧，下一次切换会把全量再带过去。 */
  callSig(CALL.uid, { a: 'media', mute: !!CALL.muted, cam: !CALL.camOff });
}

function callStart() {
  var uid = DM.cur;
  if (!uid || CALL.st !== 'idle') return;
  if (!S.room || !S.room.addStream) return toast(TR('当前浏览器不支持通话'));
  CALL.uid = uid; CALL.role = 'caller'; CALL.st = 'calling'; CALL.gotRemote = false;
  CALL.muted = false; CALL.camOff = false; CALL.facing = 'user';
  CALL.peerMuted = false; CALL.peerCamOff = false;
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
  CALL.accepting = true;   /* 取设备可能要重试 1 秒多，期间连点只算一次 */
  callStateEl.textContent = TR('正在打开摄像头…');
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
    /* 不结束通话。iOS 上这个错十有八九是"页面刚切回来"，过一两秒再点接听就过了；
       结束掉的话提示里那句"再点一次接听"根本没有按钮可点，只能干等对方重拨。
       通话面板留着，45 秒的响铃超时照样生效，不会一直挂着。 */
    if (CALL.st === 'ringing') return;
    callEnd('', true);
  });
}

function callEnd(note, notify) {
  var uid = CALL.uid, had = CALL.st, role = CALL.role, noCam = CALL.noCam,
      dur = CALL.since ? Math.floor((Date.now() - CALL.since) / 1000) : 0;
  if (notify && uid) callSig(uid, { a: 'hangup' });
  clearTimeout(CALL.timer); clearInterval(CALL.tick);
  CALL.timer = null; CALL.tick = null;
  if (CALL.stream) {
    try { if (S.room && S.room.removeStream && uid) S.room.removeStream(CALL.pushed || CALL.stream, [uid]); } catch (e) {}
    try { CALL.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
  }
  CALL.stream = null;
  CALL.pushed = null;
  /* 打码源是挂在摄像头轨上的：通话结束了它也得一起停，否则 rAF 会一直跑 */
  callBlurDispose();
  CALL.blurOn = true; CALL.blurMine = false; CALL.blurPeer = false;
  callLocalEl.srcObject = null; callRemoteEl.srcObject = null;
  CALL.st = 'idle'; CALL.uid = ''; CALL.role = ''; CALL.since = 0; CALL.gotRemote = false;
  CALL.muted = false; CALL.camOff = false; CALL.accepting = false; CALL.flipping = false;
  CALL.peerMuted = false; CALL.peerCamOff = false;
  CALL.noCam = false; CALL.noMic = false; CALL.camSeen = 0; CALL.camNames = [];
  /* 麦克风用完就还回 auto，别让 play-and-record 一直挂着（状态栏会有麦克风指示） */
  if (typeof audioSessionType === 'function') audioSessionType('auto');
  callUI();
  callPaneEl.classList.remove('on');
  /* 通话记录留在私聊线程里，只在本机，不存视频 */
  if (had === 'active' && dur > 0 && uid) {
    dmAppend(uid, { dir: role === 'caller' ? 'out' : 'in', ts: Date.now(),
      text: TR(noCam ? '语音通话' : '视频通话') + ' · ' + Math.floor(dur / 60) + ':' + ('0' + (dur % 60)).slice(-2) });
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
      CALL.muted = false; CALL.camOff = false; CALL.facing = 'user';
  CALL.peerMuted = false; CALL.peerCamOff = false;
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
    } else if (a === 'media') {
      /* 媒体开关是状态不是事件：带全量、可重复收，丢一条也能被下一条纠正。
         通话还没到 active 也先记下，等 active 时 callUI 自然会画出来。 */
      if (CALL.uid !== from) return;
      CALL.peerMuted = !!sig.mute;
      CALL.peerCamOff = !sig.cam;
      if (CALL.st === 'active') callUI();
    } else if (a === 'blur') {
      /* 对方的"我要看清"意向。只是记下来，真正换轨要等我自己也点了 */
      if (CALL.uid !== from) return;
      CALL.blurPeer = !!sig.clear;
      callBlurApply();
      callUI();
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
/* 静音和关摄像头都是"本地停轨道、连接不动"：track.enabled=false 只是让我们不再发
   声音 / 画面，SDP 和连接一条都不用重来——这是全行业的通行做法，切换是瞬时的，
   反复按也不会掉线、不会重新协商。 */
function callSetMute(on) {
  if (!CALL.stream) return;
  CALL.muted = !!on;
  CALL.stream.getAudioTracks().forEach(function (t) { t.enabled = !CALL.muted; });
  callPaintBtns();
  callSig(CALL.uid, { a: 'media', mute: CALL.muted, cam: !CALL.camOff });
}
function callSetCam(off) {
  if (!CALL.stream) return;
  var vt = CALL.stream.getVideoTracks();
  if (!vt.length) return;
  CALL.camOff = !!off;
  vt.forEach(function (t) { t.enabled = !CALL.camOff; });
  /* 摄像头关着时画面本来就是黑的，打码那段没必要继续逐帧画；打开时如果还该糊，再叫起来 */
  if (CALL.camOff) { if (CALL.blurPause) CALL.blurPause(); }
  else if (CALL.blurOn) { if (CALL.blurResume) CALL.blurResume(); }
  callUI();
  callSig(CALL.uid, { a: 'media', mute: CALL.muted, cam: !CALL.camOff });
}
callMuteBtn.onclick = function () { callSetMute(!CALL.muted); };
callCamBtn.onclick = function () {
  /* 一个摄像头都没打开成功时不装作有：点了也只是黑一块，直接说清楚 */
  if (CALL.noCam) {
    return toast(TR('没有检测到可用的摄像头。接好摄像头、关掉直播伴侣或会议软件后再拨一次'));
  }
  callSetCam(!CALL.camOff);
};
callBlurBtn.onclick = function () { callBlurToggle(); };
/* 提示层整块可点：对着糊画面的人不会先去找底下那排按钮 */
callBlurTipEl.onclick = function () { callBlurToggle(); };
callBlurTipEl.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); callBlurToggle(); }
});
callFlipBtn.onclick = function () {
  if (!CALL.stream || CALL.flipping) return;
  /* 摄像头关着还去翻转，会真把硬件点亮一次（取流就开机），既费电又违背"我关了" */
  if (CALL.camOff) return toast(TR('先打开摄像头再翻转'));
  CALL.facing = CALL.facing === 'user' ? 'environment' : 'user';
  var old = CALL.stream;
  CALL.flipping = true;
  /* iOS 的摄像头是独占句柄：只允许一个 capture session。必须先停旧流、把句柄交回去，
     再要新摄像头。反过来"先取后停"在 iPhone 上要么拿到同一个摄像头（看起来翻转没反应），
     要么直接抛 NotReadableError / InvalidStateError。 */
  try { old.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
  if (S.room && S.room.removeStream) { try { S.room.removeStream(CALL.pushed || old, [CALL.uid]); } catch (e) {} }
  CALL.pushed = null;
  /* 打码源是挂在旧摄像头轨上的，交还句柄前先把它一起扔掉，不然 canvas 还在画最后一帧 */
  callBlurDispose();
  CALL.stream = null;
  callLocalEl.srcObject = null;
  /* 停完立刻要，系统还没把句柄放回来；等一个心跳再取，比硬撞一次快 */
  setTimeout(function () {
    if (CALL.st === 'idle') { CALL.flipping = false; return; }
    callMediaRetry().then(function (st) {
      CALL.flipping = false;
      if (CALL.st === 'idle') { try { st.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
      CALL.stream = st;
      /* 新流的轨道默认是开的：静音 / 关摄像头的状态必须重新压到新流上，
         否则会出现"按钮写着已静音、对面照样听得见"这种假状态 */
      st.getAudioTracks().forEach(function (t) { t.enabled = !CALL.muted; });
      st.getVideoTracks().forEach(function (t) { t.enabled = !CALL.camOff; });
      callLocalEl.srcObject = st;
      callUI();
      return callPush();
    }).catch(function () {
      CALL.flipping = false;
      /* 旧流已经停了、新流没拿到，这时通话是"有声无画面"，不如直接结束 */
      toast(TR('切换摄像头失败'));
      if (CALL.st !== 'idle' && !CALL.stream) callEnd('', true);
    });
  }, 120);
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
/* ================= 通话/媒体自检（地址后加 ?diag 打开） =================
   iOS 上"打不开摄像头和麦克风"有四层门禁：安全上下文、用户激活窗口、系统权限、
   设备/音频会话独占。任何一层不通，用户看到的都是同一句失败提示，没法区分。
   这个面板把每层状态摊开，再分别单独要一次视频、音频、合并约束——一起要失败时，
   分开要能立刻看出到底是摄像头、麦克风，还是两者同时抢不到。
   只在 ?diag 下挂载，正常访问不受影响。 */
function callDiagOpen() {
  if (!document.body || document.getElementById('diagPane')) return;

  var standalone = (navigator.standalone === true) ||
    !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  var framed = (function () { try { return window.top !== window.self; } catch (e) { return true; } })();
  var hasMD = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  var wrap = document.createElement('div');
  wrap.id = 'diagPane';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#08090c;color:#e8eaef;' +
    'font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;' +
    'overflow:auto;-webkit-overflow-scrolling:touch;padding:16px 14px 48px;box-sizing:border-box;';

  var head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px';
  var title = document.createElement('b');
  title.style.cssText = 'font-size:16px';
  title.textContent = '通话与麦克风自检';
  var closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '关闭';
  closeBtn.style.cssText = 'background:#1b1e26;color:#c9cedb;border:0;border-radius:8px;padding:7px 14px;font-size:13px';
  closeBtn.onclick = function () { wrap.remove(); };
  head.appendChild(title);
  head.appendChild(closeBtn);
  wrap.appendChild(head);

  function mkRow(parent) {
    var d = document.createElement('div');
    d.style.cssText = 'display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #171a21';
    var a = document.createElement('span');
    a.style.cssText = 'flex:0 0 40%;color:#8b93a6';
    var b = document.createElement('span');
    b.style.cssText = 'flex:1;word-break:break-all;min-width:0';
    d.appendChild(a); d.appendChild(b);
    parent.appendChild(d);
    return function (k, v, tone) {
      a.textContent = k;
      b.textContent = v;
      b.style.color = tone === 'bad' ? '#ff6b6b' : tone === 'good' ? '#4ade80' : '#e8eaef';
    };
  }

  var env = document.createElement('div');
  wrap.appendChild(env);
  var envRow = mkRow(env);
  envRow('页面协议', location.protocol, location.protocol === 'https:' ? 'good' : 'bad');
  envRow('安全上下文', String(window.isSecureContext), window.isSecureContext ? 'good' : 'bad');
  envRow('mediaDevices', navigator.mediaDevices ? '存在' : '不存在', navigator.mediaDevices ? 'good' : 'bad');
  envRow('getUserMedia', hasMD ? '存在' : '不存在', hasMD ? 'good' : 'bad');
  envRow('独立 PWA 模式', standalone ? '是，从主屏幕图标启动' : '否，浏览器标签页', standalone ? 'bad' : null);
  envRow('被嵌在 iframe 里', framed ? '是' : '否', framed ? 'bad' : null);
  envRow('MediaRecorder', window.MediaRecorder ? '存在' : '不存在', window.MediaRecorder ? 'good' : null);
  envRow('UA', navigator.userAgent);
  /* 这一行是这次排查的关键：AVAudioSession category 一旦停在 playback，麦克风和通话
     全都拿不到设备，而报错长得像权限问题。把它摆在最上面，一眼就能看出来。 */
  var asType = '不支持该接口';
  try { if (navigator.audioSession) asType = navigator.audioSession.type; } catch (e) {}
  envRow('音频会话类型', asType,
    asType === 'playback' ? 'bad' : asType === 'play-and-record' ? 'good' : null);

  var go = document.createElement('button');
  go.type = 'button';
  go.textContent = '开始逐项测试（会请求真实权限）';
  go.style.cssText = 'margin:16px 0 4px;width:100%;padding:13px;border:0;border-radius:10px;' +
    'background:#3b6cf6;color:#fff;font-size:14px;font-weight:600;-webkit-appearance:none';
  wrap.appendChild(go);

  var out = document.createElement('div');
  wrap.appendChild(out);
  document.body.appendChild(wrap);

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function desc(st) {
    return st.getTracks().map(function (t) {
      return t.kind + (t.label ? '(' + t.label + ')' : '(无名称)');
    }).join(', ');
  }
  function probe(rowFn, label, constraints) {
    /* 取流前先把会话切成可录音：停留在 playback 时会直接抛
       "AudioSession category is not compatible with audio capture"，
       而这一项最容易被误读成权限问题。 */
    if (typeof audioSessionType === 'function') audioSessionType('play-and-record');
    return navigator.mediaDevices.getUserMedia(constraints).then(function (st) {
      var d = desc(st);
      st.getTracks().forEach(function (t) { t.stop(); });
      rowFn(label, '成功 · ' + d, 'good');
      return true;
    }).catch(function (e) {
      rowFn(label, '失败 · ' + (e.name || '?') + (e.message ? ' · ' + e.message : ''), 'bad');
      return false;
    });
  }

  go.onclick = function () {
    if (!hasMD) { go.disabled = true; go.style.opacity = '.5'; return; }
    go.disabled = true; go.style.opacity = '.5';
    out.innerHTML = '';
    var r = mkRow(out);
    r('测试顺序', '视频 → 音频 → 合并 → 朝向约束，每步间隔 450ms', null);

    var chain = Promise.resolve();
    chain = chain.then(function () {
      return probe(r, '① video:true', { video: true });
    }).then(function () { return wait(450); })
      .then(function () {
        return probe(r, '② audio:true', { audio: true });
      }).then(function () { return wait(450); })
      .then(function () {
        return probe(r, '③ {video,audio} 合并', { video: true, audio: true });
      }).then(function () { return wait(450); })
      .then(function () {
        return probe(r, '④ facingMode:ideal user', { video: { facingMode: { ideal: 'user' } } });
      }).then(function () { return wait(450); })
      .then(function () {
        /* ⑤ 逐个摄像头单独试。桌面端常有虚拟摄像头（直播伴侣 / OBS / Voicemeeter 那一套）
           排在设备列表前面，它们没在推流时一律 NotReadableError；④ 用默认约束失败
           不代表全都不行。这一步直接告诉用户哪个能开、哪个不能。 */
        if (!navigator.mediaDevices.enumerateDevices) {
          r('⑤ 逐个摄像头', '这个浏览器不能枚举设备', null);
          return;
        }
        return navigator.mediaDevices.enumerateDevices().then(function (list) {
          var cams = list.filter(function (d) { return d.kind === 'videoinput'; });
          if (!cams.length) { r('⑤ 逐个摄像头', '一个都没枚举到', 'bad'); return; }
          var i = 0;
          function next() {
            if (i >= cams.length) return;
            var d = cams[i++];
            var name = d.label || ('摄像头 #' + i);
            return probe(r, '⑤ ' + name, { video: { deviceId: { exact: d.deviceId } } })
              .then(function () { return wait(320); })
              .then(next);
          }
          return next();
        });
      });

    var perm = document.createElement('div');
    var permRow = mkRow(perm);
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'camera' }).then(function (p) {
        permRow('permissions(camera)', p.state, p.state === 'granted' ? 'good' : 'bad');
      }).catch(function (e) {
        permRow('permissions(camera)', '不支持查询 · ' + (e.name || e.message), null);
      });
    } else {
      permRow('permissions', '接口不存在', null);
    }

    var dev = document.createElement('div');
    var devRow = mkRow(dev);
    navigator.mediaDevices.enumerateDevices().then(function (ds) {
      devRow('设备枚举', ds.length ? ds.map(function (d) {
        return d.kind + (d.label ? ':' + d.label : '');
      }).join(' / ') : '空列表', ds.length ? null : 'bad');
    }).catch(function (e) {
      devRow('设备枚举', '失败 · ' + (e.name || e.message), 'bad');
    });

    chain.then(function () {
      out.appendChild(perm);
      out.appendChild(dev);
      var tip = document.createElement('div');
      tip.style.cssText = 'margin-top:14px;color:#8b93a6;line-height:1.7';
      tip.textContent = '如果①成功、③失败：摄像头和麦克风不能同时要，属于音频会话冲突。'
        + '如果①②都失败且没有权限弹窗：系统已经把权限记成拒绝了，去设置里改。'
        + '如果全是 InvalidStateError：页面还没从后台恢复，等两秒再点一次。';
      out.appendChild(tip);
      go.disabled = false;
      go.style.opacity = '1';
    });
  };
}

if (/[?&]diag\b/.test(location.search)) {
  if (document.body) callDiagOpen();
  else document.addEventListener('DOMContentLoaded', callDiagOpen);
}
