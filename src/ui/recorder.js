/* @module ui/recorder @deps - */

/* ================= 录音（组件） =================
   群聊和私聊共用一份。之前两边各写了一遍，差异攒了一堆：
     - 群聊有计时条（红点 + 0:00 + 结束键）和 60 秒上限，私聊没有
     - 码率一边 16kbps 一边 24kbps
     - 群聊入口是输入框左边常驻麦克风，私聊藏在托盘格子里

   现在统一成 mountRecorder(spec)，规格如下：
     onDone(file, ms)  录完了，拿到一个 File 和毫秒时长（发送方自己决定发哪）
     maxSeconds        最长多少秒（默认 60，到点自动停）
     kbps              码率（默认 24）
     bar               计时条容器（可选）：<span class="dot"> 和 <b>计时</b> 必须在里面
     buttons           录音态按钮（可多个，同步变色）
     canStart()        额外的前置条件（可选，返回 false 就不开录）

   用法：var r = mountRecorder({...}); r.bind(btn, btn2); r.toggle(); r.stop();
   提示文案统一走 TR()，模块不持有 toast 的别名，直接用宿主函数。 */

/* 实例登记表。不能直接 var RECORDERS = []：本模块被拼在源码的 @app 处，而宿主里
   mountRecorder 的调用点更靠前，那时这一行赋值还没跑到（数组是 undefined，
   push 直接 TypeError）。声明留在顶层（var 提升），初始化推迟到第一次 mount。 */
var RECORDERS;

/* ---------- 让出音频会话 ----------
   iOS 的 AVAudioSession 是进程级单例，全页共用一个 category：通话时 WebRTC 把它设成
   PlayAndRecord，播放语音/视频时是 Playback，而 Playback 下不允许录音。所以"刚挂完
   视频通话"或者"页面上还有声音在放"的时候按麦克风，WebKit 会抛
   AudioSession category is not compatible with audio capture。
   这不是权限问题，也不是设备被占，等一两百毫秒让会话切回来就能录——所以先停掉本页
   所有播放，再退避重试。 */
function recQuietAudio() {
  try { if (typeof curAudio !== 'undefined' && curAudio && !curAudio.paused) curAudio.pause(); } catch (e) {}
  try {
    var vs = document.querySelectorAll('video, audio');
    for (var i = 0; i < vs.length; i++) {
      if (!vs[i].paused) { try { vs[i].pause(); } catch (e) {} }
    }
  } catch (e) {}
}

function recAudioBusy(e) {
  var m = (e && e.message) || '';
  return /audio ?session|audio capture|category/i.test(m);
}

/* 取麦克风：先让出会话，失败按 0 / 300 / 800ms 退避。只有音频会话冲突值得重试，
   权限拒绝之类一次就够。 */
function recGrab() {
  var waits = [0, 300, 800];
  var i = 0;
  function attempt() {
    recQuietAudio();
    /* 关键的一步：把音频会话切成"可录音"。如果它被 playback 占着（播过语音、或者旧版本
       全局钉死过），下面这行会直接抛 InvalidStateError，重试多少次都没意义。 */
    if (typeof audioSessionType === 'function') audioSessionType('play-and-record');
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .catch(function (e) {
        if (!recAudioBusy(e)) throw e;
        i++;
        if (i >= waits.length) throw e;
        var w = waits[i];
        console.warn('[rec] iOS 音频会话还没切回来，' + w + 'ms 后重试');
        return new Promise(function (res) { setTimeout(res, w); }).then(attempt);
      });
  }
  return attempt();
}

function mountRecorder(spec) {
  var r = {
    spec: spec,
    rec: null,
    chunks: [],
    stream: null,
    start: 0,
    timer: null,
    btns: [],
    busy: false
  };

  r.el = function () {
    var b = r.spec.bar;
    if (!b) return null;
    return typeof b === 'string' ? document.getElementById(b) : b;
  };

  /* 录音态只有一个出口：按钮亮红、计时条开合、计时归零 */
  r.state = function (on) {
    r.btns.forEach(function (b) { if (b) b.classList.toggle('rec', !!on); });
    var bar = r.el();
    if (bar) bar.classList.toggle('on', !!on);
    if (!on) { clearInterval(r.timer); r.timer = null; }
  };

  r.tick = function () {
    var s = Math.floor((Date.now() - r.start) / 1000);
    var bar = r.el();
    if (bar) {
      var t = bar.querySelector('b');
      if (t) t.textContent = fmtDur(s * 1000);
    }
    if (s >= (r.spec.maxSeconds || 60)) r.stop();
  };

  r.bind = function (btn) {
    if (!btn) return;
    for (var i = 0; i < r.btns.length; i++) if (r.btns[i] === btn) return;
    r.btns.push(btn);
    if (btn.__recBound) return;
    btn.__recBound = true;
    btn.onclick = function (e) { e.stopPropagation(); r.toggle(); };
  };

  r.toggle = function () {
    if (r.rec) { r.stop(); return; }
    if (r.busy) return;
    if (r.spec.canStart && !r.spec.canStart()) return;
    r.startRec();
  };

  r.startRec = function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      return toast(TR('这个浏览器不能录音'));
    }
    r.busy = true;
    recGrab()
      .then(function (stream) {
        r.busy = false;
        /* mp4/aac 在 iOS、安卓两端都能直接解，webm 只是兜底 */
        var prefer = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
        var mime = '';
        for (var i = 0; i < prefer.length; i++) {
          if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(prefer[i])) { mime = prefer[i]; break; }
        }
        r.chunks = [];
        r.stream = stream;
        try {
          var opt = { audioBitsPerSecond: (r.spec.kbps || 24) * 1000 };
          r.rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: opt.audioBitsPerSecond } : opt);
        } catch (e) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          r.stream = null;
          return toast(TR('录音开不了，检查一下麦克风'));
        }
        r.rec.ondataavailable = function (e) { if (e.data && e.data.size) r.chunks.push(e.data); };
        r.rec.onstop = function () {
          try { r.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
          var type = (r.rec && r.rec.mimeType) || 'audio/webm';
          var ms = Date.now() - r.start;
          var blob = new Blob(r.chunks, { type: type });
          r.chunks = []; r.rec = null; r.stream = null;
          r.state(false);
          /* 麦克风放开了，会话还回自动，别让状态栏一直挂着录音指示 */
          if (typeof audioSessionType === 'function') audioSessionType('auto');
          if (ms < 600 || blob.size < 800) return toast(TR('录音太短'));
          r.spec.onDone(new File([blob], 'voice', { type: type }), ms);
        };
        r.start = Date.now();
        r.rec.start(250);
        buzz(18);
        r.state(true);
        r.tick();
        r.timer = setInterval(r.tick, 200);
      })
      .catch(function (e) {
        r.busy = false;
        /* 三次都还是"会话没切回来"，说明是上一个音频把 category 占住了（通话刚结束、
           视频还在播）。这不是权限问题，别让人去改设置，等一秒再按一次就好。 */
        if (typeof audioSessionType === 'function') audioSessionType('auto');
        if (recAudioBusy(e)) return toast(TR('麦克风还被上一个声音占着，等一两秒再按一次'));
        var n = (e && e.name) || '';
        toast(TR('无法获取麦克风') + '：' + (n === 'NotAllowedError' ? TR('权限被拒绝') : ((e && e.message) || e)));
      });
  };

  r.stop = function () {
    buzz(10);
    try { if (r.rec && r.rec.state !== 'inactive') r.rec.stop(); } catch (e) {}
  };

  /* 换房间/关面板时调：录音不能跟着带到下一个会话去 */
  r.abort = function () { r.stop(); r.state(false); };

  if (!RECORDERS) RECORDERS = [];
  RECORDERS.push(r);
  return r;
}