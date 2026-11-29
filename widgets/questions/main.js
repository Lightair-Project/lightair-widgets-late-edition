// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Late Edition's shared broadsheet palette, ink name colours and headline typesetter.
var LE = (function () {
  var root = document.documentElement;
  var PAPERS = {
    Newsprint: { pp: '#F1EAD8', rgb: [241, 234, 216], rule: '#b9ae93', hi: '#e3d9bd' },
    Cream:     { pp: '#FBF4E4', rgb: [251, 244, 228], rule: '#c5b99e', hi: '#efe5cc' },
    Grey:      { pp: '#E4E3DE', rgb: [228, 227, 222], rule: '#b4b2a9', hi: '#d5d4ce' }
  };
  var NAMES = ['#1D4E7A', '#2D6A3E', '#8A4B12', '#6A3D8F', '#8A1F2E'];
  var RTL = /[\u0590-\u08FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

  function rgb(hex) {
    var h = String(hex || '#C8261E').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var tone = PAPERS[f.paper] || PAPERS.Newsprint;
    var pct = Math.max(40, Math.min(100, f.plateOpacity == null ? 96 : +f.plateOpacity));
    var op = pct / 100;
    var acc = f.accent || '#C8261E';
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--pp', tone.pp);
    set('--pct', pct + '%');
    set('--paper-bg', 'rgba(' + tone.rgb.join(',') + ',' + op + ')');
    set('--ink', '#17140F');
    set('--ink-bg', 'rgba(23,20,15,' + op + ')');
    set('--mut', '#5A5347');
    set('--rule', tone.rule);
    set('--hi', tone.hi);
    set('--red', acc);
    set('--red-ink', lum(rgb(acc)) > 0.42 ? '#17140F' : '#FFFFFF');
    set('--s', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  function nameColour(n, isHost) {
    if (isHost) return 'var(--red)';
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  function badgeTag(b) {
    if (!b) return '';
    var label = b.toUpperCase();
    return '<span class="tag' + (b === 'host' ? ' tag-host' : '') + '">' + Kit.esc(label) + '</span>';
  }

  // Typeset a headline letter by letter at 30 ms a letter with a 4 px settle;
  // under reduce-motion or RTL text, fade in whole instead.
  function typeset(el, text) {
    var s = String(text == null ? '' : text);
    el.classList.remove('ts-fade');
    if (root.classList.contains('reduce-motion') || !s || RTL.test(s)) {
      el.textContent = s;
      void el.offsetWidth;
      el.classList.add('ts-fade');
      return;
    }
    var chars = Array.from(s);
    var step = chars.length > 24 ? Math.max(12, Math.floor(660 / chars.length)) : 30;
    el.innerHTML = chars.map(function (ch, i) {
      var safe = ch === ' ' ? ' ' : Kit.esc(ch);
      return '<span class="ts-ch" style="animation-delay:' + (i * step) + 'ms">' + safe + '</span>';
    }).join('');
  }

  return { nameColour: nameColour, badgeTag: badgeTag, typeset: typeset };
})();

// Late Edition question queue: collects chat !q commands, persists in storage, host steps with buttons.
var kickerEl = document.getElementById('kicker');
var titleEl = document.getElementById('title');
var nowEl = document.getElementById('now');
var queueEl = document.getElementById('queue');
var promptEl = document.getElementById('prompt');
var waitingEl = document.getElementById('waiting');

var seen = {};
var lastNowId = null;

function getQueue() {
  var q = Kit.get('queue', []);
  return Array.isArray(q) ? q : [];
}

function saveQueue(q) {
  Kit.put('queue', q);
}

function allowed(e, f) {
  var who = f.whoCanAsk || 'all';
  if (who === 'all') return true;
  var b = Kit.badge(e);
  if (who === 'mods') return b === 'host' || b === 'mod';
  if (who === 'subs') return b === 'host' || b === 'mod' || b === 'vip' || b === 'sub';
  return true;
}

function extract(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return null;
  if (!allowed(e, f)) return null;
  var cmd = String(f.command || '!q').trim();
  if (!cmd) return null;
  var txt = String(e.text || '').trim();
  if (txt.toLowerCase().indexOf(cmd.toLowerCase()) !== 0) return null;
  var rest = txt.slice(cmd.length);
  if (rest && !/^\s/.test(rest)) return null;
  var qText = rest.trim();
  if (!qText) return null;
  return {
    id: String(e.native_id || e.id || Date.now()),
    userId: String(e.user.id || ''),
    who: Kit.name(e),
    text: qText
  };
}

function ingest(e) {
  if (!e || seen[e.id]) return false;
  seen[e.id] = true;
  var f = Kit.fields();
  if (Kit.kind(e) === 'deletion') {
    var k = e.kind || {};
    var cur = getQueue();
    var next = cur.filter(function (item) {
      return !((k.native_id && item.id === k.native_id) || (k.user_id && item.userId === k.user_id));
    });
    if (next.length !== cur.length) {
      saveQueue(next);
      return true;
    }
    return false;
  }
  var item = extract(e, f);
  if (!item) return false;
  var q = getQueue().slice();
  if (q.some(function (x) { return x.id === item.id; })) return false;
  q.push(item);
  if (q.length > 50) q = q.slice(0, 50);
  saveQueue(q);
  return true;
}

function draw() {
  var f = Kit.fields();
  var cmd = String(f.command || '!q').trim() || '!q';
  kickerEl.textContent = f.kicker || 'From the floor';
  titleEl.textContent = f.title || 'Questions';
  promptEl.textContent = cmd + ' ' + (f.promptLabel || 'to ask');

  var q = getQueue();
  var waitingCount = Math.max(0, q.length - 1);
  waitingEl.textContent = waitingCount + ' ' + (f.waitingLabel || 'waiting');

  if (!q.length) {
    lastNowId = null;
    nowEl.innerHTML =
      '<div class="kick">' + Kit.esc(f.nowLabel || 'Now') + '</div>' +
      '<div class="now-empty">' + Kit.esc(f.emptyText || ('Type ' + cmd + ' followed by your question in chat.')) + '</div>';
    queueEl.innerHTML = '';
    return;
  }

  var cur = q[0];
  var nowLabel = f.nowLabel || 'Now';
  var askedBy = f.askedByLabel || 'asked by';
  var changed = cur.id !== lastNowId;
  lastNowId = cur.id;
  nowEl.innerHTML =
    '<div class="kick">' + Kit.esc(nowLabel) + ' &middot; ' + Kit.esc(askedBy) + ' ' + Kit.esc(cur.who) + '</div>' +
    '<div class="now-q' + (changed ? ' ts-fade' : '') + '">' + Kit.esc(cur.text) + '</div>';

  var upcoming = q.slice(1, 4);
  var nextLbl = f.nextLabel || 'Next';
  var thenLbl = f.thenLabel || 'Then';
  queueEl.innerHTML = upcoming.map(function (item, idx) {
    var lbl = idx === 0 ? nextLbl : thenLbl;
    return '<div class="m"><div class="kick">' + Kit.esc(lbl) + ' &middot; ' + Kit.esc(item.who) + '</div><div class="q">' + Kit.esc(item.text) + '</div></div>';
  }).join('');
}

lightair.on('load', function (api) {
  (api.recents || []).forEach(ingest);
  draw();
});
lightair.on('event', function (e) {
  if (ingest(e)) draw();
});
lightair.on('button', function (name) {
  if (name === 'next') {
    var q = getQueue().slice(1);
    saveQueue(q);
    draw();
  } else if (name === 'clear') {
    saveQueue([]);
    draw();
  }
});
lightair.on('storage', draw);
Kit.onFields(draw);
