/* @module ui/rows @deps - */
/* ================= 渲染 ================= */
var list = $('#list'), comp = $('#composer'), scTimer = 0;
var lastOwner = null, lastTs = 0;

/* force=true 只在"键盘开合前已贴近底部"时允许（调用方传 'near'）；
   否则键盘一弹、可见高度变小，就会把人从正在看的历史消息处硬拽到最底。 */
function scrollBottom(force) {
  var near = list.scrollHeight - list.scrollTop - list.clientHeight < 220;
  if (force === 'near') { force = near; }
  if (!force && !near) return;
  requestAnimationFrame(function () { list.scrollTop = list.scrollHeight; });
}

/* 交接时抢注会来回失败几次，"房主已离开 / 正在移交 / 已重新连上"会连着刷三遍。
   只给这几句做节流，其余系统消息照常。 */
var LEGACY_REBUILD = {
  '房主没回应，正在等别人接上': 1, '房主走了': 1, '正在换房主…': 1,
  '原房号连不上，正在重建…': 1, '房主走了，正在换人': 1
};
var LEGACY_RETRY = { '房间已关闭': 1, '房主走了，房间关了': 1 };
var SYS_ONCE = {};
SYS_ONCE[TXT_REBUILD] = 1; SYS_ONCE[TXT_RESTORED] = 1;
var sysEcho = {};
function sysMsg(text) {
  if (LEGACY_REBUILD[text]) text = TXT_REBUILD;
  else if (LEGACY_RETRY[text]) text = TXT_RETRY;
  else if (text === '房主换好了，可以接着聊' || text === '已恢复连接') text = TXT_RESTORED;
  if (SYS_ONCE[text]) {
    var now = Date.now();
    if (sysEcho[text] && now - sysEcho[text] < 20000) return;
    sysEcho[text] = now;
  }
  var el = document.createElement('div');
  el.className = 'sys';
  el.dataset.seq = String(++S.seqNo);
  el.dataset.k = text;
  el.textContent = TRS(text);
  list.appendChild(el);
  lastOwner = null; lastTs = 0;   // 打断连发合并
  scrollBottom();
}

/* 房间号就是 peerId，交接后前后两任房主共用一个 id。身份必须按"任期"判：
   只比 id 会把前任的消息算到现任头上，连左右气泡、撤回权限都会错。 */
function termOf(ts) { return ts < (S.hostSince || 0) ? 0 : 1; }
function isHostFrom(from, ts) {
  return from === APP + '-' + (S.code || '') && termOf(ts || 0) === 1;
}
/* 这条消息是不是"我发的"：普通消息比 peerId；
   但现任房主的 myId 与前任房主是同一个字符串，那条得再用任期区分。 */
function isMine(from, ts) {
  if (from === S.myId) {
    /* myId 与前任房主同串：那段历史是前任的，不是我的 */
    return !(S.role === 'host' && S.hostSince && termOf(ts || 0) === 0);
  }
  /* 接管后 myId 换成房间号了，但"我当访客时发的消息"owner 还是旧 peerId，
     时间戳在上一任期内——那也是我的，不能因为换号就不认。 */
  return !!(S.role === 'host' && S.prevMyId && from === S.prevMyId &&
            ts < (S.hostSince || 0));
}

var histNames = new Map();     /* 本机记录里的昵称：不能塞进 S.members，那会算进在线人数 */
function avatarFor(from, ts) {
  var name = isMine(from, ts) ? (S.myName || TR('我')) : (S.members.get(from) || histNames.get(from) || '?');
  var h = 0;
  for (var i = 0; i < from.length; i++) h = (h * 31 + from.charCodeAt(i)) >>> 0;
  var hue = isMine(from, ts) ? 168 : [196, 214, 262, 292, 326, 18, 42, 138][h % 8];
  var av = document.createElement('div');
  av.className = 'av';
  av.style.setProperty('--h', hue);
  av.textContent = (name || '?').slice(0, 1);
  if (SHOW_HOST_BADGE && isHostFrom(from, ts)) {
    av.classList.add('host');
    av.title = TR('房主');
    av.insertAdjacentHTML('beforeend', '<i class="hb"><svg><use href="#i-crown"/></svg></i>');
  }
  return av;
}

/* 群聊和私聊唯一的气泡构造函数：头像、昵称、发送时间、方向、间距、圆角、内边距
   全部由这里产生。任何一边要改外观，只改这一套结构即可。 */
function chatMessageRow(name, mine, ts, parent, avatar, host) {
  var el = document.createElement('div');
  el.className = 'msg ' + (mine ? 'me' : 'other');
  var stack = document.createElement('div');
  stack.className = 'stack';
  stack.innerHTML = '<div class="meta"><span class="who"></span><span class="time">' + hhmm(ts) + '</span></div><div class="body chat-bubble"></div>';
  stack.querySelector('.who').textContent = name;
  if (host) {
    var tag = document.createElement('b');
    tag.className = 'htag';
    tag.textContent = TR('房主');
    stack.querySelector('.who').appendChild(tag);
  }
  el.appendChild(avatar);
  el.appendChild(stack);
  parent.appendChild(el);
  return el;
}

function bubble(from, ts, mid) {
  var mine = isMine(from, ts);
  var grouped = (from === lastOwner) && (ts - lastTs < 60000);
  lastOwner = from; lastTs = ts;

  var who = mine ? TR('我') : (S.members.get(from) || histNames.get(from) || TR('对方'));
  /* 现任房主看前任的消息：不能把前任昵称显示成"我"，存哪用哪，没有就标前任 */
  if (mine && S.hostSince && ts < S.hostSince) who = histNames.get(from) || TR('对方');
  var el = chatMessageRow(who, mine, ts, list, avatarFor(from, ts), SHOW_HOST_BADGE && isHostFrom(from, ts));
  if (grouped) el.classList.add('grp');
  el.classList.add('new');
  el.dataset.mid = mid;
  el.dataset.seq = String(++S.seqNo);
  scrollBottom();
  return el;
}

function renderText(d) {
  if ($('.msg[data-mid="' + d.mid + '"]')) return;
  var el = bubble(d.from, d.ts, d.mid);
  var body = el.querySelector('.body');
  if (d.rp && d.rp.id) body.appendChild(quoteNode(d.rp));
  /* 大厅里发出来的私聊邀请：房号 + 一个按钮，别让人手抄六位数 */
  if (/^\d{6}$/.test(String(d.inv || '')) && !isLobby(d.inv)) {
    body.appendChild(inviteCard(d.inv));
  } else {
    var tx = document.createElement('div');
    tx.className = 'tx';
    tx.textContent = d.text;
    body.appendChild(tx);
  }
  regMsg(d.mid, el, d.from, d.ts, 'text', null);
  var rec = S.msgs.get(d.mid); if (rec) rec.text = d.text;
  if (!d.hist) {
    histPut({
      id: d.mid, room: S.code, ts: d.ts, from: d.from,
      name: (d.from === S.myId ? S.myName : (S.members.get(d.from) || '')),
      text: String(d.text || '').slice(0, 4000), kind: 'text'
    });
    histTrim(S.code);
  }
  scrollBottom();
  if (d.from !== S.myId) buzz(6);
}