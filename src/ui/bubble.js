/* @module ui/bubble @deps - */

/* ================= 气泡里的媒体节点（组件） =================
   群聊 attachMedia 和私聊 dmPaint 之前各造一份 <img> / <video>，属性（lazy、
   decoding、playsinline、x5-*）总会漏写——私聊那份就忘了 decoding，群聊图片
   少了 async。现在只有这一份，媒体尺寸也只由 .pic / .vid 决定。

   点击行为不在这里决定，由调用方传进来：
     群聊 -> openPreview(...)（带 rec、hd/full 参数）
     私聊 -> dmOpenPic(peer, mid)

   用法：
     bubbleImg(url, onClick)       // onClick 可选
     bubbleVideo(url)
     bubbleVoice(url, dur)         // 直接复用群聊的 voicePlayer
     bubbleFile({name, size, onSave})

   写成函数声明而不是 var 赋值：本模块被拼在 @app 处，宿主里 dmPaint 的调用点
   更靠前，var 形式那时还没求值；函数声明靠提升不受影响（和 composer 里
   COMPOSERS 的注释是同一个坑）。 */

function bubbleImg(url, onClick) {
  var img = document.createElement('img');
  img.className = 'pic';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = url;
  if (onClick) img.onclick = onClick;
  return img;
}

function bubbleVideo(url) {
  var v = document.createElement('video');
  v.className = 'vid';
  v.src = url;
  v.controls = true;
  v.preload = 'metadata';
  /* iOS 必须声明内联播放，否则会抢全屏播放器；x5-* 给安卓微信/QQ 内核 */
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.setAttribute('x5-playsinline', '');
  v.setAttribute('x5-video-player-type', 'h5');
  v.setAttribute('disableRemotePlayback', '');
  return v;
}

/* 语音本来就只有群聊那份播放器（波形 + 时长），私聊也用它，这里只是转发口 */
function bubbleVoice(url, dur) {
  return voicePlayer(url, dur || 0);
}

/* 文件卡：不预览，只给徽标、文件名、体积和一个保存口。
   群聊的文件消息还是纯文本占位，所以这份结构仍然只有私聊在用；
   但卡片 DOM 从 dmPaint 里搬出来之后，将来群聊要加文件卡只改这一处。 */
function bubbleFile(o) {
  o = o || {};
  var card = document.createElement('div');
  card.className = 'dm-file';
  var badge = document.createElement('div');
  badge.className = 'fi';
  badge.textContent = fileExt(o.name);
  var meta = document.createElement('div');
  meta.className = 'fn';
  var nb = document.createElement('b');
  nb.textContent = o.name || TR('文件');
  var ns = document.createElement('small');
  ns.textContent = bytesText(o.size);
  meta.appendChild(nb); meta.appendChild(ns);
  card.appendChild(badge); card.appendChild(meta);
  if (o.onSave) card.onclick = function () { o.onSave(); };
  return card;
}
