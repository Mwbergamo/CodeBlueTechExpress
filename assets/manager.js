/* CodeBlue Tech Express: Schedule Manager (technician console).
   DEMO mode (TE_CONFIG.managerUrl not set): all data lives in memory and "sent"
   emails go to the Sent tab.
   LIVE mode (TE_CONFIG.managerUrl = api/manager.php): everything is loaded from and
   saved to the server, sign-in is Microsoft 365, and an action only counts as done
   once the server confirms the customer email was handed to Microsoft 365. */
(function () {
  'use strict';
  var CFG = window.TE_CONFIG || {};
  var DEMO = !CFG.managerUrl;
  var BASE = /\/manage\/?(index\.html)?$/.test(location.pathname) ? '../' : '';
  var HOURS = [11, 12, 13, 14, 15];
  var MAX_CAP = 6, DEFAULT_CAP = 2;
  var STORE = { name: 'CodeBlue Tech Express', addr: '5020 Richmond Rd. Suite B, Warsaw, VA 22572', phone: '(804) 456-4500' };
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DENY_REASONS = [
    'We are not able to take on that kind of work in the store.',
    'We are fully booked at that time and could not find another opening that fits.',
    'That request is outside the area we serve.',
    'We are unable to help with that request.'
  ];

  var $ = function (s, r) { return (r || document).querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(n, c) { return '<svg class="i ' + (c || '') + '" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }

  /* ---------------------------------------------------------------- dates */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function key(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; }
  function isWeekday(d) { return d.getDay() >= 1 && d.getDay() <= 5; }
  var TODAY = new Date(); TODAY = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate());
  var TODAY_K = key(TODAY);
  function hourLabel(h) { return (h % 12 || 12) + ':00 ' + (h < 12 ? 'AM' : 'PM'); }
  function blockLabel(h) { return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM') + ' to ' + ((h + 1) % 12 || 12) + ((h + 1) < 12 ? ' AM' : ' PM'); }
  function timeAt(h, m) { return (h % 12 || 12) + ':' + pad(m) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function dayLong(k) { var d = parse(k); return DOWL[d.getDay()] + ', ' + MON[d.getMonth()] + ' ' + d.getDate(); }
  function dayShort(k) { var d = parse(k); return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate(); }

  // weekdays from this week's Monday for 4 weeks (capacity grid) and the upcoming 15 open-able weekdays
  var WEEKS = (function () {
    var mon = addDays(TODAY, -((TODAY.getDay() + 6) % 7)), out = [];
    for (var w = 0; w < 4; w++) { var wk = []; for (var d = 0; d < 5; d++) { wk.push(key(addDays(mon, w * 7 + d))); } out.push(wk); }
    return out;
  })();
  var UPCOMING = (function () {
    var out = [], d = TODAY;
    while (out.length < 15) { if (isWeekday(d)) { out.push(key(d)); } d = addDays(d, 1); }
    return out;
  })();
  function wd(i) { return UPCOMING[i]; }

  /* ---------------------------------------------------------------- state */
  var S = {
    signedIn: false, tab: 'requests', filter: 'action', sort: 'when',
    day: UPCOMING[0], capacity: {}, defaultCap: DEFAULT_CAP, appts: [], outbox: [], modal: null, toast: '', flash: null,
    checking: !DEMO, csrf: '', me: null, busy: false, cwOn: false, cwWarning: '', warning: '', techs: [], techMode: false, hourCap: {}, techWarning: '',
    inv: [], holds: [], invQ: '', holdView: 'active',
    sheets: [], rsReps: ['Walk-in', 'Casey Mayes', 'Michael Bergamo'], rsRates: { Warsaw: 173.25, Richmond: 180 }
  };

  /* ---------------------------------------------------------------- inventory helpers */
  var CATS = ['Laptops', 'Desktops', 'Monitors', 'Printers & Ink', 'Networking', 'Accessories', 'Other'];
  var MAX_PHOTOS = 5, HOLD_HOURS = 48;
  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  function when(ts) { var d = new Date(ts), h = d.getHours(); return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate() + ', ' + (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function holdState(h) { return (h.status === 'active' && h.expires < Date.now()) ? 'expired' : h.status; }
  function heldQty(id) { return S.holds.filter(function (h) { return h.itemId === id && holdState(h) === 'active'; }).reduce(function (n, h) { return n + h.qty; }, 0); }
  function itemById(id) { return S.inv.filter(function (i) { return i.id === id; })[0]; }
  function left(ts) { var m = Math.max(0, Math.round((ts - Date.now()) / 60000)), h = Math.floor(m / 60); return h >= 1 ? h + ' h left' : m + ' min left'; }

  /* ---------------------------------------------------------------- server (live mode) */
  function call(method, body) {
    var opts = { method: method, credentials: 'same-origin', headers: {} };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.headers['X-CSRF-Token'] = S.csrf; opts.body = JSON.stringify(body); }
    return fetch(CFG.managerUrl + (method === 'GET' ? '?action=state' : ''), opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; });
    });
  }
  function take(j) {
    S.appts = j.appts || []; S.capacity = {};
    for (var k in (j.capacity || {})) { if (Object.prototype.hasOwnProperty.call(j.capacity, k)) { S.capacity[k] = j.capacity[k]; } }
    S.defaultCap = j.defaultCap; S.outbox = j.outbox || []; S.csrf = j.csrf || S.csrf; S.me = j.me || S.me; S.signedIn = true;
    S.inv = j.inv || []; S.holds = j.holds || [];
    S.sheets = j.sheets || []; if (j.rsReps) { S.rsReps = j.rsReps; } if (j.rsRates) { S.rsRates = j.rsRates; }
    S.techs = j.techs || []; S.techMode = !!j.techMode; S.hourCap = j.hourCap || {}; S.techWarning = j.techWarning || '';
    S.cwOn = !!j.cwOn; S.cwWarning = j.cwWarning || ''; S.warning = j.warning || '';
  }
  function load(quiet) {
    return call('GET').then(function (r) {
      S.checking = false;
      if (r.status === 200) { take(r.json); }
      else if (r.status === 401) { S.signedIn = false; S.modal = null; }
      else if (!quiet) { S.toast = 'Could not reach the server. Try again in a moment.'; }
      render();
    }).catch(function () { S.checking = false; if (!quiet) { S.toast = 'Could not reach the server. Try again in a moment.'; } render(); });
  }
  /** POST an action; resolves {ok, error}. On success the returned state replaces ours. */
  function post(body) {
    return call('POST', body).then(function (r) {
      if (r.status === 200) { take(r.json); return { ok: true, json: r.json }; }
      if (r.status === 401) { S.signedIn = false; S.modal = null; render(); return { ok: false, error: 'Your session ended. Please sign in again.' }; }
      return { ok: false, error: (r.json && r.json.error) || 'Something went wrong. Please try again.' };
    }).catch(function () { return { ok: false, error: 'Could not reach the server. Nothing was changed.' }; });
  }
  function saveCap(days, cap) {
    if (DEMO) { return; }
    post({ action: 'capacity', days: days, cap: cap }).then(function (r) { if (!r.ok) { toast(r.error); load(true); } else { render(); } });
  }

  function seed() {
    var n = 0;
    function A(o) { o.id = 'R' + (++n); o.thread = o.thread || []; o.created = o.created || Date.now() - n * 3600e3; return o; }
    S.sheets = [
      { id: 'S2', email: 'ops@baysidemarine.example', sender: 'Walk-in', sentBy: 'demo', location: 'Warsaw', kind: 'Commercial', rate: 173.25, status: 'sent', fail: null, name: '', business: '', phone: '', cwCompany: null, cwStatus: null, link: '../rate-sheet/?t=demo', sent: Date.now() - 3600e3 },
      { id: 'S1', email: 'jo@example.com', sender: 'Walk-in', sentBy: 'demo', location: 'Warsaw', kind: 'Residential', rate: 173.25, status: 'signed', fail: null, name: 'Jo Marlow', business: '', phone: '(804) 555-0111', cwCompany: 40190, cwStatus: 'Active', link: null, sent: Date.now() - 86400e3 }
    ];
    S.appts = [
      A({ day: wd(0), hour: 11, name: 'Harold Pruitt', phone: '(804) 333-0142', email: 'hpruitt@example.com', address: '212 Court St, Warsaw, VA 22572', reason: 'Laptop would not start this morning.', status: 'completed', endedAt: 30 }),
      A({ day: wd(0), hour: 12, name: 'Marcy Dillard', phone: '(804) 333-0177', email: 'marcy.d@example.com', address: '88 Menokin Rd, Warsaw, VA 22572', reason: 'Setting up a new HP printer.', status: 'confirmed' }),
      A({ day: wd(1), hour: 11, name: 'Linda Carter', phone: '(804) 555-0188', email: 'linda.carter@example.com', address: '41 Main St, Heathsville, VA 22473', reason: 'Laptop is very slow and shows pop-up ads all the time.', status: 'pending' }),
      A({ day: wd(1), hour: 11, name: 'Tom Gray', phone: '(804) 555-0120', email: 'tgray@example.com', address: '9 Bay Rd, Kilmarnock, VA 22482', reason: 'Phone photos will not back up.', status: 'pending' }),
      A({ day: wd(1), hour: 11, name: 'Walter Dobbins', phone: '(804) 555-0161', email: 'wdobbins@example.com', address: '1500 Northumberland Hwy, Callao, VA 22435', reason: 'New desktop, need help moving my files over.', status: 'pending' }),
      A({ day: wd(2), hour: 11, name: 'Priya Natarajan', phone: '(804) 555-0109', email: 'priya.n@example.com', address: '17 River Dr, Warsaw, VA 22572', reason: 'Printer will not connect to the Wi-Fi.', status: 'pending' }),
      A({ day: wd(2), hour: 12, name: 'George Ellis', phone: '(804) 555-0134', email: 'gellis@example.com', address: '302 Hull St, Montross, VA 22520', reason: 'Not sure, the computer just acts strange.', status: 'pending' }),
      A({ day: wd(3), hour: 14, name: 'Janet Whitlock', phone: '(804) 555-0190', email: 'janet.w@example.com', address: '6 Church Ln, Warsaw, VA 22572', reason: '', status: 'pending' }),
      A({ day: wd(3), hour: 13, name: 'Ron Baxter', phone: '(804) 555-0146', email: 'rbaxter@example.com', address: '77 Lancaster Dr, Kilmarnock, VA 22482', reason: 'Security camera app stopped showing my cameras.', status: 'confirmed' }),
      A({ day: wd(3), hour: 13, name: 'Alice Moreno', phone: '(804) 555-0155', email: 'alice.m@example.com', address: '140 Beale Dr, Warsaw, VA 22572', reason: 'Email on my phone stopped syncing.', status: 'confirmed' }),
      A({ day: wd(4), hour: 15, name: 'Sam Reilly', phone: '(804) 555-0172', email: 'sreilly@example.com', address: '5 Oak Ln, Tappahannock, VA 22560', reason: 'Wants a quote on a full home network.', status: 'pending' }),
      A({ day: wd(5), hour: 11, name: 'Beth Carmody', phone: '(804) 555-0103', email: 'beth.c@example.com', address: '19 Shore Dr, Warsaw, VA 22572', reason: 'Tablet screen is cracked.', status: 'denied' })
    ];
    S.capacity[wd(6)] = 0;
    S.cwOn = true; S.techMode = true;
    S.techs = DEMO_MEMBERS.slice(0, 3).map(function (m) { return { id: m.id, name: m.name }; });
    var ti = 0;
    S.appts.forEach(function (a) {
      if (a.status === 'confirmed' || a.status === 'completed') { a.tech = ti++ % 2 ? { id: 12, name: 'Bea Chen', onCalendar: true } : { id: 11, name: 'Alex Roberts', onCalendar: true }; }
    });
    seedInv();
  }
  function seedInv() {
    S.inv = (window.TE_SAMPLE_INVENTORY || []).map(function (p) {
      return { id: p.id, mfg: p.mfg, name: p.name, category: p.category, description: p.description || '', price: p.price, qty: p.qty + 2,
        images: (p.images || []).slice(0, MAX_PHOTOS).map(function (u) { return { id: null, url: u }; }), listed: true };
    });
    var hn = 0, now = Date.now();
    function H(o) { var it = S.inv[o.n]; o.id = 'H' + (++hn); o.itemId = it.id; o.itemName = it.name; o.itemMfg = it.mfg; o.created = o.expires - HOLD_HOURS * 3600e3; return o; }
    if (S.inv.length > 3) {
      S.holds = [
        H({ n: 0, qty: 1, firstName: 'Carol', lastName: 'Hudgins', email: 'carol.h@example.com', phone: '(804) 555-0111', address: '33 Bay Rd, Warsaw, VA 22572', status: 'active', expires: now + 41 * 3600e3 }),
        H({ n: 1, qty: 1, firstName: 'Dennis', lastName: 'Pryor', email: 'dpryor@example.com', phone: '(804) 555-0182', address: '5 Lake Dr, Kilmarnock, VA 22482', status: 'active', expires: now + 5.5 * 3600e3 }),
        H({ n: 3, qty: 2, firstName: 'Nora', lastName: 'Bell', email: 'nbell@example.com', phone: '(804) 555-0168', address: '902 Main St, Montross, VA 22520', status: 'active', expires: now + 50 * 60e3 }),
        H({ n: 2, qty: 1, firstName: 'Walt', lastName: 'Kemp', email: 'wkemp@example.com', phone: '(804) 555-0129', address: '12 Pine St, Heathsville, VA 22473', status: 'active', expires: now - 3 * 3600e3 }),
        H({ n: 2, qty: 1, firstName: 'Irene', lastName: 'Voss', email: 'ivoss@example.com', phone: '(804) 555-0150', address: '70 Shore Rd, Callao, VA 22435', status: 'completed', expires: now - 30 * 3600e3 })
      ];
    }
  }

  /* ---------------------------------------------------------------- seats */
  function capOf(day) { return S.capacity.hasOwnProperty(day) ? S.capacity[day] : S.defaultCap; }
  /* Seats in one hour. With technicians chosen, ConnectWise decides (free technicians); otherwise the manual number per day. */
  var DEMO_MEMBERS = [{ id: 11, name: 'Alex Roberts', ident: 'aroberts' }, { id: 12, name: 'Bea Chen', ident: 'bchen' }, { id: 13, name: 'Cal Diaz', ident: 'cdiaz' }, { id: 14, name: 'Dana Ellis', ident: 'dellis' }, { id: 15, name: 'Eli Foster', ident: 'efoster' }];
  function demoBusy(day, h) { var n = 0, i; for (i = 0; i < day.length; i++) { n += day.charCodeAt(i); } return ((n + h) % 5 === 0) ? 1 : 0; }
  function capHour(day, h) {
    if (!S.techMode) { return capOf(day); }
    if (S.capacity.hasOwnProperty(day) && S.capacity[day] === 0) { return 0; }
    if (DEMO) { return Math.max(0, S.techs.length - demoBusy(day, h)); }
    return S.hourCap.hasOwnProperty(day + '|' + h) ? S.hourCap[day + '|' + h] : 0;
  }
  function dayCap(day) { return S.techMode ? Math.max.apply(null, HOURS.map(function (h) { return capHour(day, h); })) : capOf(day); }
  function freeTechsDemo(a) {
    var taken = S.appts.filter(function (x) { return x !== a && x.day === a.day && x.hour === a.hour && x.tech && active(x); }).map(function (x) { return x.tech.id; });
    return S.techs.filter(function (t, i) { return taken.indexOf(t.id) < 0 && !(i === 0 && demoBusy(a.day, a.hour)); });
  }
  function inBlock(day, h) { return S.appts.filter(function (a) { return a.day === day && a.hour === h; }); }
  function active(a) { return a.status === 'pending' || a.status === 'asked' || a.status === 'confirmed'; }
  function seats(day, h) {
    var list = inBlock(day, h), cap = capHour(day, h);
    var used = list.filter(active).length;
    var early = list.filter(function (a) { return a.status === 'completed' && a.endedAt != null && a.endedAt < 60; })
      .sort(function (x, y) { return x.endedAt - y.endedAt; });
    var free = Math.max(0, cap - used), over = Math.max(0, used - cap);
    var earlyFree = Math.min(free, early.length);
    return {
      cap: cap, used: used, free: free, over: over, earlyFree: earlyFree, fresh: free - earlyFree,
      opensFrom: earlyFree ? early[0].endedAt : null, confirmed: list.filter(function (a) { return a.status === 'confirmed'; }).length
    };
  }
  function publicLabel(day, h) {
    var s = seats(day, h);
    if (s.cap === 0) { return { cls: 'closed', t: 'Closed', n: '' }; }
    if (s.free === 0) { return { cls: 'full', t: 'Full', n: '' }; }
    if (s.fresh === 0 && s.earlyFree) { return { cls: '', t: 'Opens ' + timeAt(h, s.opensFrom), n: s.earlyFree + (s.earlyFree === 1 ? ' spot' : ' spots') }; }
    return { cls: '', t: s.free + (s.free === 1 ? ' spot open' : ' spots open'), n: s.earlyFree ? '+ ' + s.earlyFree + ' from ' + timeAt(h, s.opensFrom) : '' };
  }

  /* ---------------------------------------------------------------- emails */
  function emailFor(kind, a, ctx) {
    ctx = ctx || {};
    var first = (a.name || '').split(' ')[0] || 'there';
    var when = a.day ? dayLong(a.day) + ' at ' + hourLabel(a.hour) : '';
    var sig = '\n\nCodeBlue Tech Express\n' + STORE.addr + '\n' + STORE.phone + '\nTechnology is what we do, people are why we do it.';
    if (kind === 'confirm') {
      return { subject: 'Confirmed: your visit on ' + dayShort(a.day) + ' at ' + hourLabel(a.hour),
        body: 'Hi ' + first + ',\n\nGood news, your appointment is confirmed.\n\nWhen: ' + when + '\nWhere: ' + STORE.addr +
          '\n\nPlease bring the device you would like us to look at, along with its charger and any passwords you know. If you need to change your plans, call us at ' + STORE.phone + ' and we will help.\n\nWe look forward to seeing you.' + sig };
    }
    if (kind === 'reschedule') {
      var nw = dayLong(ctx.day) + ' at ' + hourLabel(ctx.hour);
      return { subject: 'New time for your visit: ' + dayShort(ctx.day) + ' at ' + hourLabel(ctx.hour),
        body: 'Hi ' + first + ',\n\nWe need to move your appointment. Here is the new time we have set aside for you.\n\nWas: ' + when + '\nNow: ' + nw + '\nWhere: ' + STORE.addr +
          '\n\nIf that time does not work for you, just reply to this email or call ' + STORE.phone + ' and we will find another one.\n\nThank you for your patience.' + sig };
    }
    if (kind === 'deny') {
      return { subject: 'Your CodeBlue Tech Express scheduling request',
        body: 'Hi ' + first + ',\n\nThank you for your scheduling request. Unfortunately, your request could not be met at this time.\n\nPlease contact us at 804-456-4500 or email express@codebluetechnology.com for more information.\n\nCodeBlue Tech Express' };
    }
    if (kind === 'release') {
      return { subject: 'Your hold at CodeBlue Tech Express was released',
        body: 'Hi ' + first + ',\n\nWe released your pickup hold on ' + (a.itemName || 'your item') + '. It is back on the shelf.\n\nIf you still want it, you can place a new hold on our website or call us at ' + STORE.phone + '.' + sig };
    }
    return { subject: '', body: '' };
  }
  function sendMail(kind, a, subject, body) {
    // DATA hook: POST to the central mailer. In demo, keep a copy in the Sent tab.
    S.outbox.unshift({ id: 'M' + Date.now() + Math.random(), kind: kind, to: a.email, name: a.name, subject: subject, body: body, at: Date.now() });
  }

  /* ---------------------------------------------------------------- actions */
  function holdById(id) { return S.holds.filter(function (x) { return x.id === id; })[0]; }
  function find(id) { return S.appts.filter(function (a) { return a.id === id; })[0]; }
  function toast(msg) { S.toast = msg; render(); clearTimeout(toast.t); toast.t = setTimeout(function () { S.toast = ''; render(); }, 4200); }
  function done(a, msg) { S.modal = null; S.flash = a.id; toast(msg); setTimeout(function () { S.flash = null; }, 1800); }

  function apply(kind, a, subject, body, ctx) {
    ctx = ctx || {};
    if (kind === 'confirm') { a.status = 'confirmed'; var tp = S.techs.filter(function (x) { return x.id === ctx.tech; })[0]; if (tp) { a.tech = { id: tp.id, name: tp.name, onCalendar: true }; } }
    if (kind === 'reschedule') { a.movedFrom = { day: a.day, hour: a.hour }; a.day = ctx.day; a.hour = ctx.hour; if (a.status === 'asked') { a.status = 'pending'; } }
    if (kind === 'deny') { a.status = 'denied'; }
    sendMail(kind, a, subject, body);
    var labels = { confirm: 'Confirmed', reschedule: 'Rescheduled', deny: 'Denied' };
    done(a, labels[kind] + '. Email sent to ' + a.email + '.');
  }

  /* ---------------------------------------------------------------- views */
  function stamp(day) {
    var d = parse(day);
    return '<div class="stamp" aria-hidden="true"><span class="dow">' + DOW[d.getDay()].toUpperCase() + '</span><span class="dnum">' + d.getDate() + '</span><span class="mon">' + MON[d.getMonth()].toUpperCase() + '</span></div>';
  }
  function chip(a) {
    var m = { pending: ['chip-pending', 'Needs a decision'], asked: ['chip-asked', 'Waiting on customer'], confirmed: ['chip-confirmed', 'Confirmed'], completed: ['chip-completed', 'Finished'], denied: ['chip-denied', 'Denied'] }[a.status];
    return '<span class="chip ' + m[0] + '">' + m[1] + '</span>';
  }
  function card(a) {
    var s = seats(a.day, a.hour), act = a.status === 'pending' || a.status === 'asked';
    var note = '';
    if (active(a)) {
      note = s.over ? '<p class="seatnote bad">Over capacity: ' + s.used + ' requests for ' + s.cap + (s.cap === 1 ? ' seat' : ' seats') + ' this hour.</p>'
        : '<p class="seatnote">' + s.used + ' of ' + s.cap + (s.cap === 1 ? ' seat' : ' seats') + ' taken this hour.</p>';
    }
    var thread = a.thread.length ? '<details class="thread"><summary>' + a.thread.length + (a.thread.length === 1 ? ' message' : ' messages') + ' with ' + esc(a.name.split(' ')[0]) + '</summary>' +
      a.thread.map(function (m) { return '<div class="msg"><b>' + (m.from === 'us' ? 'We asked' : a.name.split(' ')[0] + ' replied') + '</b>' + esc(m.text) + '</div>'; }).join('') + '</details>' : '';
    var chips = chip(a) + (a.sr ? '<span class="chip chip-moved" title="ConnectWise ticket number">SR#' + a.sr + '</span>' : '') + (a.cwWait ? '<span class="chip chip-warn" title="Not created in ConnectWise yet; this retries automatically">Waiting for ConnectWise</span>' : '') + (a.tech ? '<span class="chip chip-moved" title="Assigned technician. The visit is on their ConnectWise Dispatch calendar.">' + esc(a.tech.name) + '</span>' : '') + (a.movedFrom ? '<span class="chip chip-moved">Moved from ' + dayShort(a.movedFrom.day) + '</span>' : '') + (s.over && active(a) ? '<span class="chip chip-warn">Over capacity</span>' : '');
    var canConfirm = s.confirmed < s.cap;
    var btns = '';
    if (act) {
      btns = '<button class="btn btn-primary btn-sm" data-act="confirm" data-id="' + a.id + '"' + (canConfirm ? '' : ' disabled title="' + (a.cwWait ? 'Waiting for the ConnectWise ticket to be created' : 'All seats this hour are already confirmed') + '"') + '>' + ic('check') + ' Confirm</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="reschedule" data-id="' + a.id + '">' + ic('calendar') + ' Reschedule</button>' +
        '<button class="btn btn-danger btn-sm" data-act="deny" data-id="' + a.id + '">Deny</button>';
    } else if (a.status === 'confirmed') {
      btns = '<button class="btn btn-ghost btn-sm" data-act="reschedule" data-id="' + a.id + '">' + ic('calendar') + ' Reschedule</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="finish" data-id="' + a.id + '">' + ic('flag') + ' Finished</button>' +
        '<button class="btn btn-danger btn-sm" data-act="deny" data-id="' + a.id + '">Cancel</button>';
    }
    return '<article class="req' + (S.flash === a.id ? ' flash' : '') + '" id="' + a.id + '" aria-label="Request from ' + esc(a.name) + '">' +
      '<div class="req-top">' + stamp(a.day) + '<div class="req-when"><div class="req-time">' + hourLabel(a.hour) + ' to ' + hourLabel(a.hour + 1) + '</div><div class="req-chips">' + chips + '</div></div></div>' +
      '<div class="req-body"><h3>' + esc(a.name) + '</h3>' +
      '<ul class="req-contact"><li>' + ic('call') + '<a href="tel:' + esc(a.phone.replace(/\D/g, '')) + '">' + esc(a.phone) + '</a></li>' +
      '<li>' + ic('mail') + '<a href="mailto:' + esc(a.email) + '">' + esc(a.email) + '</a></li>' +
      '<li>' + ic('pin') + '<span>' + esc(a.address) + '</span></li></ul>' +
      '<p class="req-reason' + (a.reason ? '' : ' none') + '"><small>What they need</small>' + (a.reason ? esc(a.reason) : 'No details given.') + '</p>' + thread + note + '</div>' +
      (btns ? '<div class="req-actions">' + btns + '</div>' : '') + '</article>';
  }

  function vRequests() {
    var f = S.filter, list = S.appts.filter(function (a) {
      if (f === 'action') { return a.status === 'pending' || a.status === 'asked'; }
      if (f === 'all') { return true; }
      return a.status === f;
    });
    list.sort(function (x, y) { return S.sort === 'when' ? (x.day + pad(x.hour)).localeCompare(y.day + pad(y.hour)) : y.created - x.created; });
    var needs = S.appts.filter(function (a) { return a.status === 'pending' || a.status === 'asked'; }).length;
    var opts = [['action', 'Needs action'], ['confirmed', 'Confirmed'], ['completed', 'Finished'], ['denied', 'Denied'], ['all', 'All']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (f === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    return '<div class="m-intro"><h2>Booking requests</h2><p>' + needs + (needs === 1 ? ' request needs' : ' requests need') + ' a decision.</p></div>' +
      '<div class="toolbar"><label for="f-filter">Show</label><select id="f-filter" data-bind="filter">' + opts + '</select>' +
      '<label for="f-sort">Sort by</label><select id="f-sort" data-bind="sort"><option value="when"' + (S.sort === 'when' ? ' selected' : '') + '>Appointment time</option><option value="new"' + (S.sort === 'new' ? ' selected' : '') + '>Newest request</option></select></div>' +
      '<div class="reqs">' + (list.length ? list.map(card).join('') : '<div class="empty-state"><h3>All caught up</h3><p>Nothing here right now.</p></div>') + '</div>';
  }

  function vSchedule() {
    var day = S.day, cap = dayCap(day);
    var chips = UPCOMING.map(function (k) {
      var d = parse(k), pend = S.appts.filter(function (a) { return a.day === k && (a.status === 'pending' || a.status === 'asked'); }).length;
      return '<button class="daychip' + (dayCap(k) === 0 ? ' closed' : '') + '" data-act="day" data-day="' + k + '" aria-pressed="' + (k === day) + '">' + DOW[d.getDay()] + '<small>' + MON[d.getMonth()] + ' ' + d.getDate() + '</small>' + (pend ? '<span class="dot" aria-label="' + pend + ' pending">' + pend + '</span>' : '') + '</button>';
    }).join('');
    var pub = HOURS.map(function (h) { var p = publicLabel(day, h); return '<div class="pub ' + p.cls + '"><b>' + hourLabel(h) + '</b>' + esc(p.t) + (p.n ? '<br><small>' + esc(p.n) + '</small>' : '') + '</div>'; }).join('');
    var blocks = HOURS.map(function (h) {
      var s = seats(day, h), list = inBlock(day, h).filter(function (a) { return a.status !== 'denied'; });
      var pips = '', i, act = list.filter(active);
      for (i = 0; i < Math.max(s.cap, act.length); i++) {
        var a = act[i];
        pips += '<span class="pip ' + (!a ? '' : i >= s.cap ? 'over' : a.status === 'confirmed' ? 'on' : 'pend') + '" title="' + (a ? esc(a.name) : 'Open') + '"></span>';
      }
      var rows = list.map(function (a) {
        if (a.status === 'completed') {
          var pct = Math.round((a.endedAt || 60) / 60 * 100);
          return '<div class="brow done"><b>' + esc(a.name) + '</b><div class="meta"><span class="chip chip-completed">Finished ' + timeAt(h, a.endedAt || 0) + '</span></div><div class="bar"><span style="width:' + pct + '%"></span></div></div>';
        }
        return '<div class="brow"><b>' + esc(a.name) + '</b><div class="meta">' + chip(a) + '</div><small>' + esc(a.reason || 'No details given.') + '</small>' +
          (a.status === 'confirmed' ? '<button class="btn btn-ghost" data-act="finish" data-id="' + a.id + '">Finished</button>' : '<button class="btn btn-ghost" data-act="open" data-id="' + a.id + '">Review request</button>') + '</div>';
      }).join('');
      var openRows = '';
      if (s.cap && s.fresh) { openRows += '<div class="openseat">' + s.fresh + (s.fresh === 1 ? ' seat' : ' seats') + ' open to book</div>'; }
      if (s.earlyFree) { openRows += '<div class="openseat">' + s.earlyFree + (s.earlyFree === 1 ? ' seat' : ' seats') + ' open from ' + timeAt(h, s.opensFrom) + '</div>'; }
      return '<section class="block' + (s.over ? ' over' : '') + '" aria-label="' + blockLabel(h) + '"><div class="block-head"><h3>' + hourLabel(h) + '</h3><small>' + s.used + '/' + s.cap + ' booked</small></div>' +
        '<div class="pips" aria-hidden="true">' + pips + '</div>' + rows + openRows + (s.over ? '<p class="overnote">Over by ' + s.over + '. Reschedule one request.</p>' : '') + '</section>';
    }).join('');
    return '<div class="m-intro"><h2>Day schedule</h2><p>Each hour has one seat per available technician.</p></div><div class="daystrip" role="group" aria-label="Choose a day">' + chips + '</div>' +
      '<div class="public-strip"><h3>What the public calendar shows for this day</h3><p>Seats held by pending requests are already hidden from customers.</p><div class="pub-pills">' + pub + '</div></div>' +
      '<div class="day-head"><h2>' + dayLong(day) + '</h2>' + dayControl(day) + '</div>' +
      (cap === 0 ? '<div class="empty-state"><h3>Closed for appointments</h3><p>' + (S.techMode ? 'You closed this day, or no selected technician is free. Reopen it to follow their ConnectWise calendars again.' : 'Set at least one technician to open this day to the public.') + '</p></div>' : '<div class="blocks">' + blocks + '</div>');
  }
  function dayControl(day) {
    if (!S.techMode) { return stepper(day, 'Technicians available'); }
    var closed = S.capacity.hasOwnProperty(day) && S.capacity[day] === 0, c = dayCap(day);
    return '<div class="stepper"><span class="toolbar"><label>' + (closed ? 'Closed by you' : 'Free technicians, busiest hour: <b>' + c + '</b>') + '</label></span>' +
      '<button class="btn btn-ghost btn-sm" data-act="' + (closed ? 'openday' : 'closeday') + '" data-day="' + day + '">' + (closed ? 'Reopen day' : 'Close day') + '</button></div>';
  }
  function stepper(day, label) {
    var c = capOf(day);
    return '<div class="stepper" role="group" aria-label="' + label + '"><span class="toolbar"><label>' + label + '</label></span>' +
      '<button class="icon-btn" data-act="cap" data-day="' + day + '" data-d="-1" aria-label="One fewer"' + (c <= 0 ? ' disabled' : '') + '>' + ic('minus') + '</button><span class="num" aria-live="polite">' + c + '</span>' +
      '<button class="icon-btn" data-act="cap" data-day="' + day + '" data-d="1" aria-label="One more"' + (c >= MAX_CAP ? ' disabled' : '') + '>' + ic('plus') + '</button></div>';
  }

  function techCard() {
    if (!S.cwOn && !DEMO) { return ''; }
    var chips = S.techs.length ? S.techs.map(function (t) { return '<span class="chip chip-moved">' + esc(t.name) + '</span>'; }).join(' ') : '';
    return '<div class="cap-top techs"><div><h3 style="margin:0 0 4px">Technicians on Express</h3>' +
      (S.techs.length ? '<p>These ConnectWise people take Express visits. An hour is open to the public only while one of them has nothing else on their Dispatch calendar.</p><div class="tech-chips">' + chips + '</div>'
        : '<p>Choose the ConnectWise technicians who take Express visits. Until you do, the manual number of technicians per day below is used.</p>') +
      (S.techWarning ? '<p class="seatnote bad">' + esc(S.techWarning) + '</p>' : '') + '</div>' +
      '<button class="btn btn-primary btn-sm" data-act="pickTechs">' + ic('plus') + ' ' + (S.techs.length ? 'Change technicians' : 'Choose technicians') + '</button></div>';
  }
  function vCapacityTech() {
    var weeks = WEEKS.map(function (wk, wi) {
      var days = wk.map(function (k) {
        var d = parse(k), past = k < TODAY_K, closed = S.capacity.hasOwnProperty(k) && S.capacity[k] === 0, c = dayCap(k);
        var used = Math.max.apply(null, HOURS.map(function (h) { return seats(k, h).used; }));
        var over = Math.max.apply(null, HOURS.map(function (h) { return seats(k, h).over; }));
        return '<div class="capday' + (past ? ' past' : '') + (closed || c === 0 ? ' zero' : '') + (over ? ' conflict' : '') + '"><h4>' + DOW[d.getDay()] + '<small>' + MON[d.getMonth()] + ' ' + d.getDate() + (k === TODAY_K ? ' (today)' : '') + '</small></h4>' +
          '<div class="stepper"><span class="num">' + c + '</span><span class="small">free at best</span></div>' +
          '<p class="small' + (over ? ' bad' : '') + '">' + (closed ? 'Closed by you' : c === 0 ? 'Nobody free' : over ? 'Over by ' + over + ' in a busy hour' : 'Busiest hour: ' + used + ' of ' + c) + '</p>' +
          (past ? '' : '<button class="btn btn-ghost btn-sm" data-act="' + (closed ? 'openday' : 'closeday') + '" data-day="' + k + '">' + (closed ? 'Reopen' : 'Close day') + '</button>') + '</div>';
      }).join('');
      return '<section class="week"><div class="week-head"><h3>' + (wi === 0 ? 'This week' : wi === 1 ? 'Next week' : 'Week of ' + dayShort(wk[0])) + '</h3></div><div class="week-days">' + days + '</div></section>';
    }).join('');
    return '<div class="m-intro"><h2>Capacity</h2><p>Seats come from the technicians you chose and their ConnectWise Dispatch calendars. Close a day by hand for holidays or events.</p></div>' + techCard() + weeks;
  }
  function vCapacity() {
    if (S.techMode) { return vCapacityTech(); }
    var top = '<div class="cap-top"><div><h3 style="margin:0 0 4px">Default for open days</h3><p>Used for any day you have not set yourself.</p></div>' +
      '<div class="stepper"><button class="icon-btn" data-act="defcap" data-d="-1" aria-label="Lower default"' + (S.defaultCap <= 0 ? ' disabled' : '') + '>' + ic('minus') + '</button><span class="num">' + S.defaultCap + '</span>' +
      '<button class="icon-btn" data-act="defcap" data-d="1" aria-label="Raise default"' + (S.defaultCap >= MAX_CAP ? ' disabled' : '') + '>' + ic('plus') + '</button></div></div>';
    var weeks = WEEKS.map(function (wk, wi) {
      var days = wk.map(function (k) {
        var d = parse(k), c = capOf(k), past = k < TODAY_K;
        var used = Math.max.apply(null, HOURS.map(function (h) { return seats(k, h).used; }));
        var over = Math.max.apply(null, HOURS.map(function (h) { return seats(k, h).over; }));
        var pctv = c ? Math.min(100, Math.round(used / c * 100)) : 0;
        return '<div class="capday' + (past ? ' past' : '') + (c === 0 ? ' zero' : '') + (over ? ' conflict' : '') + '"><h4>' + DOW[d.getDay()] + '<small>' + MON[d.getMonth()] + ' ' + d.getDate() + (k === TODAY_K ? ' (today)' : '') + '</small></h4>' +
          '<div class="stepper"><button class="icon-btn" data-act="cap" data-day="' + k + '" data-d="-1" aria-label="Fewer technicians on ' + dayShort(k) + '"' + (past || c <= 0 ? ' disabled' : '') + '>' + ic('minus') + '</button><span class="num">' + c + '</span>' +
          '<button class="icon-btn" data-act="cap" data-day="' + k + '" data-d="1" aria-label="More technicians on ' + dayShort(k) + '"' + (past || c >= MAX_CAP ? ' disabled' : '') + '>' + ic('plus') + '</button></div>' +
          '<div class="meter" aria-hidden="true"><span style="width:' + pctv + '%"></span></div>' +
          '<p class="small' + (over ? ' bad' : '') + '">' + (c === 0 ? 'Closed to the public' : over ? 'Over by ' + over + ' in a busy hour' : 'Busiest hour: ' + used + ' of ' + c) + '</p></div>';
      }).join('');
      var sel = '<option value="">Set all days to...</option>' + [0, 1, 2, 3, 4, 5, 6].map(function (n) { return '<option value="' + n + '">' + n + (n === 0 ? ' (closed)' : n === 1 ? ' technician' : ' technicians') + '</option>'; }).join('');
      return '<section class="week"><div class="week-head"><h3>' + (wi === 0 ? 'This week' : wi === 1 ? 'Next week' : 'Week of ' + dayShort(wk[0])) + '</h3><span class="set"><label for="wk' + wi + '" class="visually-hidden">Set whole week</label><select id="wk' + wi + '" data-week="' + wi + '">' + sel + '</select></span></div><div class="week-days">' + days + '</div></section>';
    }).join('');
    return '<div class="m-intro"><h2>Capacity</h2><p>How many technicians can take appointments each day. Zero closes the day.</p></div>' + techCard() + top + weeks;
  }

  function thumb(i) {
    var im = i.images && i.images[0];
    return '<span class="inv-thumb">' + (im ? '<img src="' + esc(im.url) + '" alt="">' : ic('box')) + '</span>';
  }
  function vInventory() {
    var q = S.invQ.trim().toLowerCase();
    var items = S.inv.filter(function (i) { return !q || (i.name + ' ' + i.mfg + ' ' + i.category).toLowerCase().indexOf(q) >= 0; });
    var rows = items.map(function (i) {
      var held = heldQty(i.id), avail = Math.max(0, i.qty - held);
      return '<div class="inv-row' + (i.listed ? '' : ' unlisted') + '">' + thumb(i) +
        '<div class="inv-main"><b>' + esc(i.name) + '</b><small>Part ' + esc(i.mfg) + ' &middot; ' + esc(i.category) + ' &middot; ' + i.images.length + (i.images.length === 1 ? ' photo' : ' photos') + '</small></div>' +
        '<div class="inv-num"><small>Price</small>' + money.format(i.price) + '</div>' +
        '<div class="inv-num"><small>On hand</small>' + i.qty + '</div>' +
        '<div class="inv-num"><small>On hold</small>' + held + '</div>' +
        '<div class="inv-num' + (avail === 0 ? ' zero' : '') + '"><small>Available</small>' + avail + '</div>' +
        '<div class="inv-end">' + (i.listed ? '<span class="chip chip-confirmed">On website</span>' : '<span class="chip chip-completed">Hidden</span>') +
        '<button class="btn btn-ghost btn-sm" data-act="edititem" data-id="' + i.id + '">Edit</button></div></div>';
    }).join('');
    var hv = S.holdView;
    var holds = S.holds.filter(function (h) { var st = holdState(h); return hv === 'active' ? st === 'active' : st !== 'active'; })
      .sort(function (a, b) { return hv === 'active' ? a.expires - b.expires : b.expires - a.expires; });
    var hcards = holds.map(function (h) {
      var st = holdState(h), soon = st === 'active' && h.expires - Date.now() < 6 * 3600e3;
      var chipc = st === 'active' ? (soon ? 'chip-pending' : 'chip-confirmed') : st === 'completed' ? 'chip-completed' : 'chip-denied';
      var label = st === 'active' ? 'Held, ' + left(h.expires) : st === 'completed' ? 'Picked up' : st === 'released' ? 'Released' : 'Hold expired';
      return '<article class="req hold"><div class="req-body"><div class="req-chips"><span class="chip ' + chipc + '">' + label + '</span><span class="chip chip-moved">Qty ' + h.qty + '</span></div>' +
        '<h3>' + esc(h.itemName) + '</h3><small class="seatnote">Part ' + esc(h.itemMfg) + (st === 'active' ? ' &middot; until ' + when(h.expires) : '') + '</small>' +
        '<ul class="req-contact"><li>' + ic('people') + '<span>' + esc(h.firstName + ' ' + h.lastName) + '</span></li><li>' + ic('call') + '<a href="tel:' + esc(h.phone.replace(/\D/g, '')) + '">' + esc(h.phone) + '</a></li>' +
        '<li>' + ic('mail') + '<a href="mailto:' + esc(h.email) + '">' + esc(h.email) + '</a></li><li>' + ic('pin') + '<span>' + esc(h.address) + '</span></li></ul></div>' +
        (st === 'active' ? '<div class="req-actions"><button class="btn btn-primary btn-sm" data-act="pickup" data-id="' + h.id + '">' + ic('check') + ' Picked up</button><button class="btn btn-ghost btn-sm" data-act="release" data-id="' + h.id + '">Release hold</button></div>' : '') + '</article>';
    }).join('');
    return '<div class="m-intro"><h2>Inventory</h2><p>' + S.inv.length + (S.inv.length === 1 ? ' item' : ' items') + '. Anything marked On website shows on the public store page.</p></div>' +
      '<div class="toolbar"><div class="grow"><label for="inv-q" class="visually-hidden">Search inventory</label><input type="search" id="inv-q" data-bind="invQ" placeholder="Search name, part number or category" value="' + esc(S.invQ) + '"></div>' +
      '<button class="btn btn-primary" data-act="newitem">' + ic('plus') + ' Add item</button></div>' +
      '<div class="inv-list">' + (rows || '<div class="empty-state"><h3>No items yet</h3><p>Add your first item to put it on the website.</p></div>') + '</div>' +
      '<div class="m-intro" style="margin-top:36px"><h2>Pickup holds</h2><div class="toolbar" style="margin:0"><label for="hv">Show</label><select id="hv" data-bind="holdView"><option value="active"' + (hv === 'active' ? ' selected' : '') + '>Active holds</option><option value="history"' + (hv === 'history' ? ' selected' : '') + '>History</option></select></div></div>' +
      '<p class="m-sub">Customers hold items for ' + HOLD_HOURS + ' hours. Picked up removes the item from stock. Release or expiry puts it back on the website.</p>' +
      '<div class="reqs">' + (hcards || '<div class="empty-state"><h3>' + (hv === 'active' ? 'No active holds' : 'No history yet') + '</h3></div>') + '</div>';
  }

  function vMail() {
    if (!S.outbox.length) { return '<div class="m-intro"><h2>Sent emails</h2></div><div class="empty-state"><h3>Nothing sent yet</h3><p>Confirm, reschedule or deny a request and the email shows up here.</p></div>'; }
    var label = { confirm: 'Confirmed', reschedule: 'Rescheduled', deny: 'Denied', release: 'Hold released' };
    return '<div class="m-intro"><h2>Sent emails</h2><p>' + (DEMO ? 'Demo mode: these were not actually delivered.' : 'Copies of what customers received.') + '</p></div><div class="mails">' +
      S.outbox.map(function (m) {
        return '<details class="mail"><summary><span class="chip ' + (m.kind === 'deny' ? 'chip-denied' : m.kind === 'confirm' ? 'chip-confirmed' : 'chip-asked') + '">' + label[m.kind] + '</span><span class="subj">' + esc(m.subject) + '</span><span class="to">to ' + esc(m.name) + ' (' + esc(m.to) + ')</span></summary><pre>' + esc(m.body) + '</pre></details>';
      }).join('') + '</div>';
  }

  /* ---------------------------------------------------------------- rate sheets */
  var RS_LABEL = { sent: 'Waiting for customer', signing: 'Signing', signed: 'Signed, in ConnectWise', failed: 'Signed, ConnectWise needs a retry', void: 'Cancelled' };
  function vSheets() {
    var rows = S.sheets.map(function (x) {
      var who = x.business || x.name || x.email || 'Walk-in customer', chip = x.status === 'signed' ? 'chip-confirmed' : x.status === 'failed' ? 'chip-warn' : x.status === 'void' ? 'chip-denied' : 'chip-pending';
      var rec = BASE + 'api/ratesheet-record.php?id=' + encodeURIComponent(x.id);
      var acts = DEMO || x.status === 'void' ? '' : '<a class="btn btn-ghost btn-sm" href="' + rec + '" target="_blank" rel="noopener">' + (x.status === 'sent' ? 'View record' : 'Signed copy (PDF)') + '</a>';
      if (x.status === 'sent') {
        acts += (x.link ? '<a class="btn btn-ghost btn-sm" href="' + esc(x.link) + '" target="_blank" rel="noopener">Open form</a>' : '') +
          (x.email ? '<button class="btn btn-ghost btn-sm" data-act="rsresend" data-id="' + x.id + '">Resend email</button>' : '') +
          '<button class="btn btn-danger btn-sm" data-act="rsvoid" data-id="' + x.id + '">Cancel</button>';
      } else if (x.status === 'failed') { acts += '<button class="btn btn-primary btn-sm" data-act="rsretry" data-id="' + x.id + '">Retry ConnectWise</button>'; }
      return '<article class="mail" style="padding:14px 16px;display:grid;gap:6px"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between"><strong>' + (DEMO || x.status === 'void' ? esc(who) : '<a href="' + rec + '" target="_blank" rel="noopener" style="color:inherit">' + esc(who) + '</a>') + '</strong><span class="chip ' + chip + '">' + RS_LABEL[x.status] + '</span></div>' +
        '<div class="to">' + esc(x.location) + ' ' + esc(x.kind) + ', ' + money.format(x.rate) + '/hr' + (x.email ? ' | ' + esc(x.email) : '') + (x.phone ? ' | ' + esc(x.phone) : '') + ' | sent by ' + esc(x.sender) + ' on ' + when(x.sent * (x.sent < 1e12 ? 1000 : 1)) + '</div>' +
        (x.cwCompany ? '<div class="to">ConnectWise company #' + x.cwCompany + (x.cwStatus ? ', status ' + esc(x.cwStatus) : '') + '</div>' : '') +
        (x.fail ? '<p class="seatnote bad">' + esc(x.fail) + '</p>' : '') + (acts ? '<div style="display:flex;flex-wrap:wrap;gap:8px">' + acts + '</div>' : '') + '</article>';
    }).join('');
    return '<div class="m-intro"><h2>Rate sheets</h2><p>Send a customer the rates to review and sign. A signed sheet adds them to ConnectWise as an Active company.</p><button class="btn btn-primary" data-act="newrs">' + ic('plus') + ' New rate sheet</button></div>' +
      (S.sheets.length ? '<div class="mails">' + rows + '</div>' : '<div class="empty-state"><h3>No rate sheets yet</h3><p>Press New rate sheet, pick Walk-in or a team member, and send it to the customer.</p></div>');
  }
  function rsModal(M) {
    var sel = function (id, key, opts) { return '<select id="' + id + '" data-rs="' + key + '">' + opts.map(function (o) { return '<option' + (M[key] === o ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'; };
    return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">New rate sheet</h2>' +
      '<p class="modal-sub">The customer reviews the rates, fills in their details and signs. No payment details are collected.</p><form class="form" id="rs-form" novalidate>' +
      '<div class="field"><label for="rs-sender">Sent by</label>' + sel('rs-sender', 'sender', S.rsReps) + '</div>' +
      '<div class="field"><label for="rs-loc">Rate location</label>' + sel('rs-loc', 'location', ['Warsaw', 'Richmond']) + '<p class="seatnote">' + money.format(S.rsRates[M.location] || 0) + ' per hour</p></div>' +
      '<div class="field"><label for="rs-kind">Account type</label>' + sel('rs-kind', 'acct', ['Commercial', 'Residential']) + '</div>' +
      '<label class="check"><input type="checkbox" data-rs="counter"' + (M.counter ? ' checked' : '') + '> <span>Customer is at the counter. Open the form here instead of emailing it.</span></label>' +
      (M.counter ? '' : '<div class="field"><label for="rs-email">Customer email</label><input id="rs-email" type="email" data-rs="email" value="' + esc(M.email) + '" placeholder="name@example.com" autocomplete="off"></div>') +
      '<p class="modal-err" id="m-err" role="alert">' + esc(M.err || '') + '</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-act="close">Cancel</button>' +
      '<button type="submit" class="btn btn-primary"' + (S.busy ? ' disabled' : '') + '>' + ic('send') + ' ' + (S.busy ? 'Working...' : M.counter ? 'Open the form' : 'Send rate sheet') + '</button></div></form></div></div>';
  }

  /* ---------------------------------------------------------------- modals */
  function mailForm(kind, a, ctx, extra, title, sub, cta) {
    var m = emailFor(kind, a, ctx);
    return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">' + title + '</h2><p class="modal-sub">' + sub + '</p>' +
      '<form class="form" id="m-form" novalidate>' + (extra || '') +
      '<div class="field"><label for="m-to">To</label><input id="m-to" type="text" value="' + esc(a.name + ' <' + a.email + '>') + '" readonly></div>' +
      '<div class="field"><label for="m-subj">Subject</label><input id="m-subj" type="text" value="' + esc(m.subject) + '"></div>' +
      '<div class="field"><label for="m-body">Message</label><textarea id="m-body">' + esc(m.body) + '</textarea></div>' +
      '<p class="modal-err" id="m-err" role="alert"></p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-act="close">Cancel</button><button type="submit" class="btn btn-primary">' + ic('send') + ' ' + cta + '</button></div></form></div></div>';
  }
  function techField(M) {
    if (!S.techMode) { return ''; }
    if (M.free === undefined) { return '<p class="modal-sub">Checking who is free in ConnectWise...</p>'; }
    var list = M.free || [];
    if (!list.length) { return '<p class="seatnote bad">No selected technician is free at this time in ConnectWise. Reschedule this request or deny it.</p>'; }
    return '<div class="field"><label for="m-tech">Technician for this visit</label><select id="m-tech" data-modal="tech"><option value="">Choose a technician...</option>' +
      list.map(function (t) { return '<option value="' + t.id + '"' + (+M.tech === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></div>';
  }
  /* approving a request: step 1 puts the customer in ConnectWise (company + contact), step 2 saves the service ticket under them */
  function demoAcct(a) {
    var p = a.name.trim().split(/\s+/), last = p.length > 1 ? p.pop() : '', m = /^(.+?),\s*([^,]+),\s*([A-Za-z]{2})\s+(\d{5})/.exec(a.address || '');
    return { name: a.name.trim(), first: p.join(' '), last: last, phone: a.phone, email: a.email, addr1: m ? m[1] : a.address, city: m ? m[2] : '', state: m ? m[3] : '', zip: m ? m[4] : '', company: 0, contact: 0, territory: 'Warsaw' };
  }
  function confirmModal(M, a) {
    var first = esc(a.name.split(' ')[0]), when = dayLong(a.day) + ' at ' + hourLabel(a.hour);
    if (!S.cwOn) {
      return mailForm('confirm', a, {}, techField(M), 'Confirm ' + first + '\'s visit', when + '. This sends the confirmation email.', 'Confirm and send');
    }
    var ac = M.acct = M.acct || JSON.parse(JSON.stringify(a.acct || demoAcct(a)));
    var step = M.step || (a.cwCompany ? 2 : 1);
    if (step === 1) {
      var f = function (k, label, ph) { return '<div class="field"><label for="ac-' + k + '">' + label + '</label><input id="ac-' + k + '" data-acct="' + k + '" type="text" value="' + esc(ac[k]) + '" autocomplete="off"' + (ph ? ' placeholder="' + ph + '"' : '') + '></div>'; };
      var body = ac.company
        ? '<p class="seatnote">This customer already has a ConnectWise account (company #' + ac.company + '), so it will be used. Nothing new is created.</p>'
        : f('name', 'Company name') + '<div class="mrow">' + f('first', 'Contact first name') + f('last', 'Contact last name') + '</div><div class="mrow">' + f('email', 'Email') + f('phone', 'Phone') + '</div>' +
          f('addr1', 'Street address') + '<div class="mrow">' + f('city', 'City') + '<div class="mrow">' + f('state', 'State') + f('zip', 'ZIP') + '</div></div>' +
          '<p class="seatnote">Status <b>Active</b> &nbsp;|&nbsp; Territory <b>' + esc(ac.territory || 'Warsaw') + '</b></p>';
      return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">Approve ' + first + ': step 1 of 2</h2>' +
        '<p class="modal-sub">First, the customer is set up in ConnectWise. Then you will review the service ticket. ' + esc(when) + '.</p><div class="form">' + body +
        '<p class="modal-err" id="m-err" role="alert">' + esc(M.err || '') + '</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-act="close">Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-act="mkacct"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Creating...' : ac.company ? 'Use this account and continue' : 'Create company in ConnectWise') + '</button></div></div></div></div>';
    }
    var tk = M.tk = M.tk || { summary: a.ticketSummary || ('Express visit - ' + a.name + ' - ' + dayShort(a.day) + ' ' + hourLabel(a.hour)), text: a.ticketText || ('Website visit request\n\nWhen: ' + when + '\nName: ' + a.name + '\nPhone: ' + a.phone + '\nEmail: ' + a.email + '\nAddress: ' + a.address + '\n\nWhat they need:\n' + (a.reason || '')) };
    var extra = '<p class="seatnote">Company <b>' + esc(ac.name) + '</b>' + (a.cwCompany ? ' (#' + a.cwCompany + ')' : '') + ', Active. The ticket is saved on this company and ConnectWise takes it from there.</p>' +
      '<div class="field"><label for="tk-sum">Ticket summary</label><input id="tk-sum" data-tk="summary" type="text" maxlength="100" value="' + esc(tk.summary) + '"></div>' +
      '<div class="field"><label for="tk-txt">Ticket details</label><textarea id="tk-txt" data-tk="text" style="min-height:150px">' + esc(tk.text) + '</textarea></div>' + techField(M);
    return mailForm('confirm', a, {}, extra, 'Approve ' + first + ': step 2 of 2', 'Review the ticket and the confirmation email, then save. ' + esc(when) + '.', 'Create ticket and confirm');
  }
  function vModal() {
    var M = S.modal; if (!M) { return ''; }
    var a = M.id && M.kind !== 'item' && M.kind !== 'release' ? find(M.id) : null;
    if (M.kind === 'item') {
      var d = M.draft, imgs = d.images, isNew = !M.id, err = M.err || '';
      var photos = imgs.map(function (u, i) {
        return '<div class="ph"><img src="' + esc(u.url) + '" alt="Photo ' + (i + 1) + '">' + (i === 0 ? '<span class="chip chip-confirmed">Main</span>' : '<button type="button" class="btn btn-ghost" data-act="mainphoto" data-i="' + i + '">Make main</button>') +
          '<button type="button" class="btn btn-danger" data-act="rmphoto" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">Remove</button></div>';
      }).join('');
      var catOpts = CATS.map(function (c) { return '<option' + (d.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
      return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">' + (isNew ? 'Add an item' : 'Edit item') + '</h2>' +
        '<p class="modal-sub">This is what customers see on the store page.</p><form class="form" id="item-form" novalidate>' +
        '<div class="field"><label for="d-name">Item name</label><input id="d-name" data-draft="name" type="text" value="' + esc(d.name) + '" placeholder="HP 15.6 in Laptop, Ryzen 5, 16 GB"></div>' +
        '<div class="mrow"><div class="field"><label for="d-mfg">MFG part number</label><input id="d-mfg" data-draft="mfg" type="text" value="' + esc(d.mfg) + '"></div>' +
        '<div class="field"><label for="d-cat">Category</label><select id="d-cat" data-draft="category">' + catOpts + '</select></div></div>' +
        '<div class="field"><label for="d-desc">Description</label><textarea id="d-desc" data-draft="description" style="min-height:110px">' + esc(d.description) + '</textarea></div>' +
        '<div class="mrow"><div class="field"><label for="d-price">Price (USD)</label><input id="d-price" data-draft="price" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(d.price) + '"></div>' +
        '<div class="field"><label for="d-qty">Quantity on hand</label><input id="d-qty" data-draft="qty" type="number" min="0" step="1" inputmode="numeric" value="' + esc(d.qty) + '"></div></div>' +
        '<div class="field"><label>Photos <span class="opt">(up to ' + MAX_PHOTOS + ', the first is the main photo)</span></label><div class="photos">' + photos +
        (imgs.length < MAX_PHOTOS ? '<label class="ph add" for="d-files">' + ic('plus') + '<span>Add photos</span><input id="d-files" type="file" accept="image/*" multiple class="visually-hidden"></label>' : '') + '</div></div>' +
        '<label class="check"><input type="checkbox" data-draft="listed"' + (d.listed ? ' checked' : '') + '> Show on the website</label>' +
        '<p class="modal-err" role="alert">' + esc(err) + '</p><div class="modal-actions">' +
        (!isNew ? '<button type="button" class="btn btn-danger" data-act="rmitem" style="margin-right:auto">' + (M.confirmRm ? 'Click again to remove' : 'Remove item') + '</button>' : '') +
        '<button type="button" class="btn btn-ghost" data-act="close">Cancel</button><button type="submit" class="btn btn-primary"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Saving...' : isNew ? 'Add item' : 'Save changes') + '</button></div></form></div></div>';
    }
    if (M.kind === 'release') {
      var hh = holdById(M.id);
      return mailForm('release', { name: hh.firstName + ' ' + hh.lastName, email: hh.email, itemName: hh.itemName }, {}, '', 'Release this hold', 'The item goes back on the website. The customer gets this email.', 'Release and send');
    }
    if (M.kind === 'rs') { return rsModal(M); }
    if (M.kind === 'techs') {
      var q = (M.q || '').toLowerCase(), picked = Object.keys(M.sel).filter(function (k) { return M.sel[k]; }).length;
      var rows = !M.members ? '<p class="modal-sub">' + (M.err ? '' : 'Loading ConnectWise members...') + '</p>' : M.members.filter(function (m) { return !q || (m.name + ' ' + m.ident).toLowerCase().indexOf(q) >= 0; }).map(function (m) {
        return '<label class="check tech-row"><input type="checkbox" data-techid="' + m.id + '"' + (M.sel[m.id] ? ' checked' : '') + '> <span>' + esc(m.name) + (m.ident ? ' <small>' + esc(m.ident) + '</small>' : '') + '</span></label>';
      }).join('');
      return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">Technicians on Express</h2>' +
        '<p class="modal-sub">Choose who takes Express visits. Anything on their ConnectWise Dispatch calendar (any board, project or activity) makes them busy for that hour, and a confirmed visit is added to the technician you pick.</p>' +
        '<div class="form"><div class="field"><label for="tech-q">Search</label><input id="tech-q" type="search" data-bind="techQ" value="' + esc(M.q || '') + '" placeholder="Name or ConnectWise login"></div>' +
        '<div class="tech-list" role="group" aria-label="ConnectWise members">' + rows + '</div>' +
        '<p class="modal-err" role="alert">' + esc(M.err || '') + '</p><div class="modal-actions"><span class="modal-sub" style="margin:0 auto 0 0">' + picked + ' selected</span><button type="button" class="btn btn-ghost" data-act="close">Cancel</button>' +
        '<button type="button" class="btn btn-primary" data-act="savetechs"' + (!M.members || S.busy ? ' disabled' : '') + '>' + (S.busy ? 'Saving...' : 'Save technicians') + '</button></div></div></div></div>';
    }
    if (M.kind === 'confirm') { return confirmModal(M, a); }
    if (M.kind === 'deny') {
      var cancel = a.status === 'confirmed';
      var rs = '';
      return mailForm('deny', a, {}, rs, cancel ? 'Cancel this appointment' : 'Deny this request', 'A short email goes to ' + esc(a.email) + ' and the seat is released. Nothing is added to ConnectWise.', cancel ? 'Cancel and send' : 'Deny and send');
    }
    if (M.kind === 'reschedule') {
      var days = UPCOMING.map(function (k) {
        var ok = dayCap(k) > 0 && HOURS.some(function (h) { return (k !== a.day || h !== a.hour) && seats(k, h).free > 0; });
        return '<button type="button" class="pick-day" data-act="pickday" data-day="' + k + '" aria-pressed="' + (M.day === k) + '"' + (ok ? '' : ' disabled') + '>' + DOW[parse(k).getDay()] + '<small>' + MON[parse(k).getMonth()] + ' ' + parse(k).getDate() + '</small></button>';
      }).join('');
      var hrs = M.day ? '<div class="pick-hours">' + HOURS.map(function (h) {
        var s = seats(M.day, h), same = M.day === a.day && h === a.hour;
        return '<button type="button" class="pick-day" data-act="pickhour" data-hour="' + h + '" aria-pressed="' + (M.hour === h) + '"' + (s.free > 0 && !same ? '' : ' disabled') + '>' + hourLabel(h) + '<small>' + (same ? 'Current' : s.free ? s.free + (s.free === 1 ? ' seat open' : ' seats open') : 'Full') + '</small></button>';
      }).join('') + '</div>' : '<p class="modal-sub">Pick a day first.</p>';
      var pick = '<div class="field"><label>New day</label><div class="pick-days">' + days + '</div><label>New hour</label>' + hrs + '</div>';
      if (!M.day || M.hour == null) {
        return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">Reschedule ' + esc(a.name.split(' ')[0]) + '\'s visit</h2><p class="modal-sub">Now: ' + dayLong(a.day) + ' at ' + hourLabel(a.hour) + '. Only hours with an open seat can be picked.</p><div class="form">' + pick +
          '<p class="modal-err" id="m-err" role="alert"></p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-act="close">Cancel</button><button type="button" class="btn btn-primary" disabled>Pick a time</button></div></div></div></div>';
      }
      return mailForm('reschedule', a, { day: M.day, hour: M.hour }, pick, 'Reschedule ' + esc(a.name.split(' ')[0]) + '\'s visit', 'Now: ' + dayLong(a.day) + ' at ' + hourLabel(a.hour) + '.', 'Reschedule and send');
    }
    if (M.kind === 'finish') {
      var opts = [[15, 'about 15 minutes in'], [30, 'about 30 minutes in'], [45, 'about 45 minutes in'], [60, 'the full hour']].map(function (o) { return '<button type="button" class="btn ' + (M.at === o[0] ? 'btn-primary' : 'btn-ghost') + '" data-act="finishat" data-at="' + o[0] + '">' + (o[0] === 60 ? 'Full hour' : ':' + pad(o[0])) + '</button>'; }).join('');
      var at = M.at;
      return '<div class="backdrop" data-act="backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1" id="modal"><h2 id="m-title">Finished early?</h2><p class="modal-sub">' + esc(a.name) + ', ' + hourLabel(a.hour) + '. Tell us when you wrapped up. ' +
        'Time left in the hour opens back up on the public calendar.</p><div class="form"><div class="modal-actions" style="justify-content:flex-start">' + opts + '</div>' +
        (at != null ? '<p class="modal-sub" style="margin:0">' + (at < 60 ? 'The seat opens again from ' + timeAt(a.hour, at) + '.' : 'The seat is released at the end of the hour.') + '</p>' : '') +
        '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-act="close">Cancel</button><button type="button" class="btn btn-primary" data-act="finishgo"' + (at == null ? ' disabled' : '') + '>End appointment</button></div></div></div></div>';
    }
    return '';
  }

  /* ---------------------------------------------------------------- shell */
  function vGate() {
    if (S.checking) { return '<div class="gate"><div class="gate-card"><p>Loading...</p></div></div>'; }
    return '<div class="gate"><div class="gate-card"><img class="logo-on-light" src="' + BASE + 'assets/img/logo-full.png" alt="CodeBlue Technology Express"><img class="logo-on-dark" src="' + BASE + 'assets/img/logo-white.png" alt="" aria-hidden="true">' +
      '<h1>Schedule Manager</h1><p>For CodeBlue Tech Express technicians. Sign in with your CodeBlue Microsoft 365 account.</p>' +
      '<button class="btn btn-primary btn-block" data-act="signin">Sign in with Microsoft</button>' +
      '<p class="gate-note">' + (DEMO ? 'Demo mode: this button just opens the console with sample requests. The live version uses the same Microsoft 365 sign-in as Solutions Hub.' : 'Access is limited to CodeBlue staff.') + '</p></div></div>';
  }
  function vApp() {
    var needs = S.appts.filter(function (a) { return a.status === 'pending' || a.status === 'asked'; }).length;
    var nHolds = S.holds.filter(function (h) { return holdState(h) === 'active'; }).length;
    var tabs = [['requests', 'Requests', needs], ['schedule', 'Schedule', 0], ['capacity', 'Capacity', 0], ['inventory', 'Inventory', nHolds], ['sheets', 'Rate sheets', S.sheets.filter(function (x) { return x.status === 'failed'; }).length], ['mail', 'Sent emails', 0]];
    var main = S.tab === 'requests' ? vRequests() : S.tab === 'schedule' ? vSchedule() : S.tab === 'capacity' ? vCapacity() : S.tab === 'inventory' ? vInventory() : S.tab === 'sheets' ? vSheets() : vMail();
    return '<header class="site-header"><div class="container"><a class="brand" href="./" aria-label="Schedule Manager"><img class="brand-logo logo-on-light" src="' + BASE + 'assets/img/logo-full.png" alt="CodeBlue Technology Express" width="137" height="50"><img class="brand-logo logo-on-dark" src="' + BASE + 'assets/img/logo-white.png" alt="" width="137" height="50" aria-hidden="true"></a>' +
      '<div class="bar-right"><span class="bar-title">Schedule Manager</span><span class="pill">' + (DEMO ? 'DEMO' : 'LIVE') + '</span><button class="btn btn-ghost btn-sm" data-act="signout">Sign out</button></div></div></header>' +
      (DEMO ? '<div class="demo-bar"><div class="container">' + ic('info') + '<span>Demo mode. Sample requests, nothing is saved and no email is really sent.</span></div></div>' : '') +
      (S.cwWarning ? '<div class="demo-bar"><div class="container">' + ic('info') + '<span>' + esc(S.cwWarning) + '</span></div></div>' : '') +
      '<div class="tabs-wrap"><div class="container"><div class="tabs" role="tablist">' + tabs.map(function (t) {
        return '<button class="tab" role="tab" data-act="tab" data-tab="' + t[0] + '" aria-selected="' + (S.tab === t[0]) + '">' + t[1] + (t[2] ? ' <span class="count hot">' + t[2] + '</span>' : t[0] === 'mail' && S.outbox.length ? ' <span class="count">' + S.outbox.length + '</span>' : '') + '</button>';
      }).join('') + '</div></div></div><main class="m-main" id="main"><div class="container">' + main + '</div></main>';
  }
  function render() {
    var root = $('#root'), ae = document.activeElement, id = ae && ae.id, sx = window.scrollX, sy = window.scrollY, bd = $('.backdrop'), bst = bd ? bd.scrollTop : 0;
    root.innerHTML = (S.signedIn ? vApp() : vGate()) + vModal() + (S.toast ? '<div class="toast" role="status">' + esc(S.toast) + '</div>' : '');
    window.scrollTo(sx, sy);
    var nb = $('.backdrop'); if (nb && bst) { nb.scrollTop = bst; }
    if (S.modal) { var m = $('#modal'); if (m && !(ae && m.contains(ae))) { var f = $('#m-q') || $('#m-subj') || m; if (!root.dataset.focused || root.dataset.focused !== S.modal.kind + S.modal.id) { f.focus(); root.dataset.focused = S.modal.kind + S.modal.id; } } }
    else { root.dataset.focused = ''; if (id) { var again = document.getElementById(id); if (again) { again.focus(); } } }
  }

  /* ---------------------------------------------------------------- events */
  function openModal(kind, id) {
    var M = { kind: kind, id: id };
    if (kind === 'deny') { M.reason = 0; }
    if (kind === 'confirm' && S.techMode) {
      var ap = find(id);
      if (DEMO) { M.free = freeTechsDemo(ap); if (M.free.length === 1) { M.tech = M.free[0].id; } }
      else {
        post({ action: 'freetechs', id: id, day: ap.day, hour: ap.hour }).then(function (r) {
          if (!S.modal || S.modal !== M) { return; }
          if (r.ok) { M.free = r.json.free || []; if (M.free.length === 1) { M.tech = M.free[0].id; } }
          else { M.free = []; }
          render();
        });
      }
    }
    S.modal = M; render();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]'); if (!t) { return; }
    var act = t.getAttribute('data-act'), id = t.getAttribute('data-id');
    if (act === 'backdrop') { if (e.target === t) { S.modal = null; render(); } return; }
    if (act === 'signin') { if (DEMO) { S.signedIn = true; render(); } else { location.href = BASE + 'api/auth/login.php'; } return; }
    if (act === 'signout') {
      if (DEMO) { S.signedIn = false; S.modal = null; render(); }
      else { post({ action: 'signout' }).then(function () { S.signedIn = false; S.modal = null; S.appts = []; render(); }); }
      return;
    }
    if (act === 'tab') { S.tab = t.getAttribute('data-tab'); render(); window.scrollTo(0, 0); return; }
    if (act === 'day') { S.day = t.getAttribute('data-day'); render(); return; }
    if (act === 'cap') { var k = t.getAttribute('data-day'), c = capOf(k) + (+t.getAttribute('data-d')); S.capacity[k] = Math.max(0, Math.min(MAX_CAP, c)); render(); saveCap([k], S.capacity[k]); return; }
    if (act === 'closeday' || act === 'openday') {
      var cd = t.getAttribute('data-day');
      if (act === 'closeday') { S.capacity[cd] = 0; } else { delete S.capacity[cd]; }
      render();
      if (!DEMO) { post(act === 'closeday' ? { action: 'capacity', days: [cd], cap: 0 } : { action: 'openday', days: [cd] }).then(function (r) { if (!r.ok) { toast(r.error); load(true); } else { render(); } }); }
      return;
    }
    if (act === 'pickTechs') {
      var sel = {}; S.techs.forEach(function (x) { sel[x.id] = true; });
      var TM = { kind: 'techs', members: null, sel: sel, q: '', err: '' };
      S.modal = TM;
      if (DEMO) { TM.members = DEMO_MEMBERS; render(); return; }
      render();
      post({ action: 'members' }).then(function (r) {
        if (S.modal !== TM) { return; }
        if (r.ok) { TM.members = r.json.members || []; } else { TM.err = r.error; }
        render();
      });
      return;
    }
    if (act === 'savetechs') {
      var TM2 = S.modal, ids = Object.keys(TM2.sel).filter(function (k) { return TM2.sel[k]; }).map(Number);
      if (DEMO) {
        S.techs = DEMO_MEMBERS.filter(function (m) { return ids.indexOf(m.id) >= 0; }).map(function (m) { return { id: m.id, name: m.name }; });
        S.techMode = S.techs.length > 0; S.modal = null; toast(S.techMode ? 'Saved ' + S.techs.length + ' technicians.' : 'No technicians chosen. The manual number per day applies.'); return;
      }
      if (S.busy) { return; }
      S.busy = true; render();
      post({ action: 'savetechs', ids: ids }).then(function (r) {
        S.busy = false;
        if (r.ok) { S.modal = null; toast(S.techMode ? 'Saved. Seats now follow their ConnectWise calendars.' : 'No technicians chosen. The manual number per day applies.'); }
        else if (S.signedIn) { TM2.err = r.error; render(); }
      });
      return;
    }
    if (act === 'newrs') { S.modal = { kind: 'rs', id: 'new', sender: 'Walk-in', location: 'Warsaw', acct: 'Commercial', counter: false, email: '', err: '' }; render(); return; }
    if (act === 'rsresend' || act === 'rsvoid' || act === 'rsretry') {
      var sh = S.sheets.filter(function (x) { return x.id === id; })[0]; if (!sh || S.busy) { return; }
      if (act === 'rsvoid' && !window.confirm('Cancel this rate sheet? The customer\'s link will stop working.')) { return; }
      if (DEMO) {
        if (act === 'rsresend') { toast('Demo: email re-sent to ' + sh.email + '.'); }
        else if (act === 'rsvoid') { sh.status = 'void'; sh.link = null; render(); toast('Rate sheet cancelled.'); }
        else { sh.status = 'signed'; sh.fail = null; sh.cwCompany = 40211; sh.cwStatus = 'Active'; render(); toast('Added to ConnectWise as Active.'); }
        return;
      }
      S.busy = true; render();
      post({ action: act === 'rsresend' ? 'rs_resend' : act === 'rsvoid' ? 'rs_void' : 'rs_retry', id: id }).then(function (r) {
        S.busy = false;
        if (!r.ok) { toast(r.error); load(true); return; }
        toast(act === 'rsresend' ? 'Email sent again.' : act === 'rsvoid' ? 'Rate sheet cancelled.' : S.warning || 'Added to ConnectWise as Active.');
      });
      return;
    }
    if (act === 'defcap') {
      S.defaultCap = Math.max(0, Math.min(MAX_CAP, S.defaultCap + (+t.getAttribute('data-d')))); render();
      if (!DEMO) { post({ action: 'defaultcap', cap: S.defaultCap }).then(function (r) { if (!r.ok) { toast(r.error); load(true); } else { render(); } }); }
      return;
    }
    if (act === 'open') { S.tab = 'requests'; S.filter = 'all'; S.flash = id; render(); var el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'center' }); } setTimeout(function () { S.flash = null; render(); }, 1800); return; }
    if (act === 'newitem') { S.modal = { kind: 'item', id: null, draft: { name: '', mfg: '', category: 'Laptops', description: '', price: '', qty: '1', images: [], listed: true } }; render(); return; }
    if (act === 'edititem') { var it = itemById(id); S.modal = { kind: 'item', id: id, draft: { name: it.name, mfg: it.mfg, category: it.category, description: it.description, price: String(it.price), qty: String(it.qty), images: it.images.map(function (x) { return { id: x.id, url: x.url }; }), listed: it.listed } }; render(); return; }
    if (act === 'rmphoto') { S.modal.draft.images.splice(+t.getAttribute('data-i'), 1); render(); return; }
    if (act === 'mainphoto') { var im = S.modal.draft.images.splice(+t.getAttribute('data-i'), 1)[0]; S.modal.draft.images.unshift(im); render(); return; }
    if (act === 'rmitem') {
      var cur = itemById(S.modal.id);
      if (heldQty(cur.id)) { S.modal.err = 'This item has active holds. Release or finish them first.'; render(); return; }
      if (!S.modal.confirmRm) { S.modal.confirmRm = true; render(); return; }
      if (DEMO) { S.inv = S.inv.filter(function (x) { return x.id !== cur.id; }); S.modal = null; toast('Removed ' + cur.name + '.'); return; }
      post({ action: 'removeitem', id: cur.id }).then(function (r) { if (r.ok) { S.modal = null; toast('Removed ' + cur.name + '.'); } else { S.modal.err = r.error; S.modal.confirmRm = false; render(); } });
      return;
    }
    if (act === 'pickup') {
      var h = holdById(id), it3 = itemById(h.itemId);
      if (DEMO) { h.status = 'completed'; if (it3) { it3.qty = Math.max(0, it3.qty - h.qty); } toast('Marked picked up. Stock updated.'); return; }
      post({ action: 'pickup', id: id }).then(function (r) { if (r.ok) { toast('Marked picked up. Stock updated.'); } else { toast(r.error); load(true); } });
      return;
    }
    if (act === 'release') { openModal('release', id); return; }
    if (act === 'mkacct') {
      var MA = S.modal, ap = MA && find(MA.id); if (!ap || S.busy) { return; }
      if (!MA.acct.company && (!(MA.acct.name || '').trim() || !(MA.acct.first || '').trim())) { MA.err = 'Enter the company name and the contact\'s first name.'; render(); return; }
      if (DEMO) { ap.cwCompany = ap.cwCompany || 40000 + Math.floor(Math.random() * 900); MA.step = 2; MA.err = ''; render(); return; }
      S.busy = true; MA.err = ''; render();
      post({ action: 'cw_company', id: ap.id, acct: MA.acct }).then(function (r) {
        S.busy = false;
        if (S.modal !== MA) { return; }
        if (r.ok) { MA.step = 2; MA.err = ''; } else { MA.err = r.error; }
        render();
      });
      return;
    }
    if (act === 'confirm' || act === 'deny' || act === 'reschedule' || act === 'finish') { openModal(act, id); return; }
    if (act === 'close') { S.modal = null; render(); return; }
    if (act === 'pickday') { S.modal.day = t.getAttribute('data-day'); S.modal.hour = null; render(); return; }
    if (act === 'pickhour') { S.modal.hour = +t.getAttribute('data-hour'); render(); return; }
    if (act === 'finishat') { S.modal.at = +t.getAttribute('data-at'); render(); return; }
    if (act === 'finishgo') {
      var a = find(S.modal.id), at = S.modal.at, fin = function () { done(a, at < 60 ? 'Appointment ended. The seat reopens from ' + timeAt(a.hour, at) + '.' : 'Appointment finished.'); };
      if (DEMO) { a.status = 'completed'; a.endedAt = at; fin(); return; }
      post({ action: 'finish', id: a.id, at: at }).then(function (r) { if (r.ok) { fin(); if (S.warning) { toast(S.warning); } } else { S.modal = null; toast(r.error); load(true); } });
      return;
    }
  });
  function shrink(file, done) {
    var r = new FileReader();
    r.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1000, sc = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var q = 0.82, u = c.toDataURL('image/jpeg', q);
        while (u.length * 0.75 > 430000 && q > 0.4) { q -= 0.1; u = c.toDataURL('image/jpeg', q); }
        done(u);
      };
      img.onerror = function () { done(null); };
      img.src = r.result;
    };
    r.onerror = function () { done(null); };
    r.readAsDataURL(file);
  }
  /** Live save: item first, then photo removals, additions and ordering, one request at a time. */
  function saveItemLive(M, rec) {
    var d = M.draft, orig = M.id ? itemById(M.id).images.map(function (x) { return x.id; }) : [], iid;
    S.busy = true; render();
    var fail = function (msg) { S.busy = false; M.err = msg; render(); load(true); return Promise.reject(); };
    var step = function (body) { return post(body).then(function (r) { if (!r.ok) { return fail(r.error); } return r; }); };
    var body = { action: 'saveitem', name: rec.name, mfg: rec.mfg, category: rec.category, description: rec.description, price: rec.price, qty: rec.qty, listed: rec.listed };
    if (M.id) { body.id = M.id; }
    step(body).then(function (r) {
      iid = r.json.savedId;
      var keep = d.images.filter(function (x) { return x.id; }).map(function (x) { return x.id; });
      var chain = Promise.resolve();
      orig.filter(function (x) { return keep.indexOf(x) < 0; }).forEach(function (x) { chain = chain.then(function () { return step({ action: 'delphoto', id: x }); }); });
      d.images.filter(function (x) { return !x.id; }).forEach(function (x) { chain = chain.then(function () { return step({ action: 'addphoto', itemId: iid, data: x.url }); }); });
      return chain;
    }).then(function () {
      var now = itemById(iid), have = now ? now.images.map(function (x) { return x.id; }) : [], keep2 = d.images.filter(function (x) { return x.id; }).map(function (x) { return x.id; });
      var fresh = have.filter(function (x) { return keep2.indexOf(x) < 0; }), want = d.images.map(function (x) { return x.id || fresh.shift(); });
      var chain = Promise.resolve();
      if (want.join() !== have.join()) { for (var k = want.length - 1; k >= 0; k--) { (function (pid) { chain = chain.then(function () { return step({ action: 'mainphoto', id: pid }); }); })(want[k]); } }
      return chain;
    }).then(function () { S.busy = false; S.modal = null; toast('Saved ' + rec.name + '.'); }).catch(function () {});
  }
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'd-files') {
      var room = MAX_PHOTOS - S.modal.draft.images.length, files = Array.prototype.slice.call(t.files, 0, room), pending = files.length;
      if (!pending) { return; }
      files.forEach(function (f) { shrink(f, function (u) { if (u) { S.modal.draft.images.push({ id: null, url: u }); } if (--pending === 0) { render(); } }); });
      return;
    }
    if (t.getAttribute('data-techid')) { S.modal.sel[t.getAttribute('data-techid')] = t.checked; var cnt = $('.modal-actions .modal-sub'); if (cnt) { cnt.textContent = Object.keys(S.modal.sel).filter(function (k) { return S.modal.sel[k]; }).length + ' selected'; } return; }
    if (t.getAttribute('data-rs')) { var rk = t.getAttribute('data-rs'); S.modal[rk] = t.type === 'checkbox' ? t.checked : t.value; if (rk === 'email') { return; } S.modal.err = ''; render(); return; }
    if (t.getAttribute('data-modal') === 'tech') { S.modal.tech = t.value ? +t.value : null; return; }
    if (t.getAttribute('data-bind') === 'techQ') { return; }
    if (t.getAttribute('data-draft')) { S.modal.draft[t.getAttribute('data-draft')] = t.type === 'checkbox' ? t.checked : t.value; return; }
    if (t.getAttribute('data-bind')) { S[t.getAttribute('data-bind')] = t.value; render(); return; }
    if (t.getAttribute('data-week') != null) { if (t.value === '') { return; } var wkDays = WEEKS[+t.getAttribute('data-week')].filter(function (k) { return k >= TODAY_K; }); wkDays.forEach(function (k) { S.capacity[k] = +t.value; }); render(); if (wkDays.length) { saveCap(wkDays, +t.value); } return; }
    if (t.getAttribute('data-modal') === 'reason') { S.modal.reason = +t.value; render(); }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.getAttribute('data-rs') === 'email') { S.modal.email = t.value; return; }
    if (t.getAttribute('data-acct') && S.modal && S.modal.acct) { S.modal.acct[t.getAttribute('data-acct')] = t.value; return; }
    if (t.getAttribute('data-tk') && S.modal && S.modal.tk) { S.modal.tk[t.getAttribute('data-tk')] = t.value; return; }
    if (t.getAttribute('data-bind') === 'techQ') { S.modal.q = t.value; render(); var tq = $('#tech-q'); if (tq) { tq.focus(); tq.setSelectionRange(tq.value.length, tq.value.length); } return; }
    if (t.getAttribute('data-bind') === 'invQ') { S.invQ = t.value; render(); var q = $('#inv-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } return; }
    if (t.getAttribute('data-draft')) { S.modal.draft[t.getAttribute('data-draft')] = t.type === 'checkbox' ? t.checked : t.value; return; }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id === 'rs-form') {
      e.preventDefault();
      var R = S.modal, kind = R.acct || 'Commercial';
      if (S.busy) { return; }
      if (!R.counter && !/^\S+@\S+\.\S+$/.test((R.email || '').trim())) { R.err = 'Enter the customer\'s email address.'; render(); return; }
      if (DEMO) {
        var fake = { id: 'S' + Date.now(), email: R.counter ? '' : R.email.trim(), sender: R.sender, sentBy: 'demo', location: R.location, kind: kind, rate: S.rsRates[R.location], status: 'sent', fail: null, name: '', business: '', phone: '', cwCompany: null, cwStatus: null, link: '../rate-sheet/?t=demo', sent: Date.now() };
        S.sheets.unshift(fake); S.modal = null; render(); toast(R.counter ? 'Demo: the form would open on this device.' : 'Demo: rate sheet emailed to ' + fake.email + '.'); return;
      }
      S.busy = true; render();
      var win = R.counter ? window.open('', '_blank') : null;   // opened now so the browser allows it, pointed at the form below
      post({ action: 'rs_send', email: R.email || '', sender: R.sender, location: R.location, kind: kind, counter: !!R.counter }).then(function (r) {
        S.busy = false;
        if (!r.ok) { if (win) { win.close(); } if (S.signedIn && S.modal === R) { R.err = r.error; render(); } return; }
        S.modal = null; render(); S.tab = 'sheets'; render();
        if (win && r.json.rsLink) { win.location.href = r.json.rsLink; toast('Rate sheet opened for the customer.'); } else { toast('Rate sheet emailed to ' + R.email.trim() + '.'); }
      });
      return;
    }
    if (e.target.id === 'item-form') {
      e.preventDefault();
      var M2 = S.modal, d = M2.draft, price = parseFloat(d.price), qty = parseInt(d.qty, 10), er = '';
      if (S.busy) { return; }
      if (!d.name.trim()) { er = 'Please enter an item name.'; }
      else if (!d.mfg.trim()) { er = 'Please enter the MFG part number.'; }
      else if (isNaN(price) || price < 0) { er = 'Please enter a price.'; }
      else if (isNaN(qty) || qty < 0 || String(qty) !== String(d.qty).trim()) { er = 'Quantity must be a whole number, zero or more.'; }
      else if (M2.id && qty < heldQty(M2.id)) { er = 'Quantity cannot be lower than the ' + heldQty(M2.id) + ' currently on hold.'; }
      if (er) { M2.err = er; render(); return; }
      var rec = { name: d.name.trim(), mfg: d.mfg.trim(), category: d.category, description: d.description.trim(), price: Math.round(price * 100) / 100, qty: qty, images: d.images.slice(0, MAX_PHOTOS), listed: !!d.listed };
      if (!DEMO) { saveItemLive(M2, rec); return; }
      if (M2.id) { var cur2 = itemById(M2.id); Object.keys(rec).forEach(function (k) { cur2[k] = rec[k]; }); toast('Saved ' + rec.name + '.'); }
      else { rec.id = 'I' + Date.now(); S.inv.unshift(rec); toast('Added ' + rec.name + '.'); }
      S.modal = null; render(); return;
    }
    if (e.target.id === 'm-form' && S.modal.kind === 'release') {
      e.preventDefault();
      var hh = holdById(S.modal.id), su = $('#m-subj').value.trim(), bo = $('#m-body').value.trim(), er2 = $('#m-err');
      if (!su || !bo) { er2.textContent = 'Subject and message cannot be empty.'; return; }
      if (DEMO) { hh.status = 'released'; sendMail('release', { name: hh.firstName + ' ' + hh.lastName, email: hh.email }, su, bo); S.modal = null; toast('Hold released. Email sent to ' + hh.email + '.'); return; }
      if (S.busy) { return; }
      S.busy = true; er2.textContent = 'Sending...';
      post({ action: 'release', id: hh.id, subject: su, body: bo }).then(function (r) {
        S.busy = false;
        if (r.ok) { S.modal = null; toast('Hold released. Email sent to ' + hh.email + '.'); }
        else if (S.signedIn) { er2.textContent = r.error; if (/no longer/i.test(r.error)) { load(true); } }
      });
      return;
    }
    if (e.target.id !== 'm-form') { return; }
    e.preventDefault();
    var M = S.modal, a = find(M.id), subj = $('#m-subj').value.trim(), body = $('#m-body').value.trim(), err = $('#m-err');
    if (!subj || !body) { err.textContent = 'Subject and message cannot be empty.'; return; }
    if (M.kind === 'confirm' && seats(a.day, a.hour).confirmed >= seats(a.day, a.hour).cap) { err.textContent = 'All seats this hour are already confirmed.'; return; }
    if (M.kind === 'confirm' && S.techMode && !M.tech) { err.textContent = M.free && !M.free.length ? 'No technician is free at this time.' : 'Choose which technician takes this visit.'; var ms = $('#m-tech'); if (ms) { ms.focus(); } return; }
    var ctx = { day: M.day, hour: M.hour, tech: M.tech };
    if (DEMO) { apply(M.kind, a, subj, body, ctx); return; }
    if (S.busy) { return; }
    S.busy = true; err.textContent = 'Sending...';
    var btn = e.target.querySelector('button[type="submit"]'); if (btn) { btn.disabled = true; }
    post({ action: M.kind, id: a.id, subject: subj, body: body, day: M.day, hour: M.hour, tech: ctx.tech, ticket_summary: M.tk ? M.tk.summary : '', ticket_text: M.tk ? M.tk.text : '' }).then(function (r) {
      S.busy = false;
      if (r.ok) {
        var labels = { confirm: 'Confirmed', reschedule: 'Rescheduled', deny: 'Denied' };
        done(a, labels[M.kind] + '. Email sent to ' + a.email + '.' + (S.warning ? ' ' + S.warning : ''));
      } else if (S.signedIn) {
        err.textContent = r.error; if (btn) { btn.disabled = false; }
        if (/already|no longer|no open seat|already confirmed/i.test(r.error)) { load(true); }
      }
    });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.modal) { S.modal = null; render(); } });

  if (DEMO) { seed(); render(); }
  else {
    render();
    load();
    // Pick up new requests without anyone reloading; never disturb an open dialog.
    setInterval(function () { if (S.signedIn && !S.modal && !S.busy && !document.hidden) { load(true); } }, 60000);
  }
})();
