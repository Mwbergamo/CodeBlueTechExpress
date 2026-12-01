/* CodeBlue Technology Express: site behavior.
   Everything here is guarded by element checks, so one file serves every page.
   Live connections come from window.TE_CONFIG (see config.js). With none set,
   the site runs in demo mode and says so on screen. */
(function () {
  'use strict';

  var CFG = window.TE_CONFIG || {};
  var HOURS = [11, 12, 13, 14, 15]; // slots start 11 AM through 3 PM, one hour each
  var MAX_WEEKS_AHEAD = 8;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function icon(id, cls) { return '<svg class="i ' + (cls || '') + '" aria-hidden="true"><use href="#i-' + id + '"/></svg>'; }
  function postJSON(url, payload) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || d.ok === false) { throw new Error(d.error || 'Request failed'); }
        return d;
      });
    });
  }

  /* ---------------------------------------------------------------- nav */
  var toggle = $('#nav-toggle');
  var mobileNav = $('#nav-mobile');
  if (toggle && mobileNav) {
    toggle.addEventListener('click', function () {
      var open = mobileNav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  /* -------------------------------------------------------------- dates */
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; }
  function mondayOf(d) { var x = startOfDay(d); var dow = x.getDay(); return addDays(x, dow === 0 ? -6 : 1 - dow); }
  function slotKey(d, h) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(h) + ':00'; }
  function slotStart(d, h) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 0, 0); }
  function hourLabel(h) { var h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ':00 ' + (h < 12 ? 'AM' : 'PM'); }
  function dayShort(d) { return d.toLocaleDateString('en-US', { weekday: 'short' }); }
  function monthDay(d) { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function longDay(d) { return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); }
  function rangeLabel(d, h) { return longDay(d) + ', ' + hourLabel(h) + ' to ' + hourLabel(h + 1); }

  /* ------------------------------------------------------- availability */
  var booked = null;              // Set of slot keys from the server, or null in demo mode
  var pending = {};               // slots requested during this visit
  function demoBooked(key) {      // stable made-up pattern so the demo looks lived in
    var h = 0, i;
    for (i = 0; i < key.length; i++) { h = (h * 31 + key.charCodeAt(i)) >>> 0; }
    return h % 5 === 0;
  }
  function isBooked(key) { return booked ? booked[key] === true : demoBooked(key); }
  function isOpen(d, h) {
    var key = slotKey(d, h);
    return slotStart(d, h) > new Date() && !isBooked(key) && !pending[key];
  }
  function loadAvailability() {
    if (!CFG.availabilityUrl) { return Promise.resolve(); }
    var from = startOfDay(new Date());
    var to = addDays(from, MAX_WEEKS_AHEAD * 7);
    var url = CFG.availabilityUrl + (CFG.availabilityUrl.indexOf('?') < 0 ? '?' : '&') +
      'from=' + slotKey(from, 0).slice(0, 10) + '&to=' + slotKey(to, 0).slice(0, 10);
    return fetch(url).then(function (r) { return r.json(); }).then(function (list) {
      booked = {};
      (list || []).forEach(function (iso) { booked[String(iso).slice(0, 16)] = true; });
    }).catch(function () { booked = null; });
  }
  function nextOpen(n) {
    var out = [], d = startOfDay(new Date()), guard = 0;
    while (out.length < n && guard < MAX_WEEKS_AHEAD * 7) {
      if (d.getDay() >= 1 && d.getDay() <= 5) {
        HOURS.forEach(function (h) { if (out.length < n && isOpen(d, h)) { out.push({ d: d, h: h }); } });
      }
      d = addDays(d, 1); guard++;
    }
    return out;
  }

  /* -------------------------------------------------- hero ticket slots */
  function renderTicket() {
    var ul = $('#hero-slots');
    if (!ul) { return; }
    var slots = nextOpen(3);
    ul.innerHTML = slots.map(function (s) {
      return '<li><a href="' + esc(ul.getAttribute('data-href') || '#') + '"><span>' + esc(hourLabel(s.h)) +
        '</span><span class="day">' + esc(dayShort(s.d) + ', ' + monthDay(s.d)) + '</span></a></li>';
    }).join('') || '<li><a href="' + esc(ul.getAttribute('data-href') || '#') + '"><span>See the calendar</span><span class="day"></span></a></li>';
  }

  /* ---------------------------------------------------------- inventory */
  var inventory = [];
  var inventoryDemo = false;
  var CAT_ICON = { 'Laptops': 'laptop', 'Desktops': 'desktop', 'Printers & Ink': 'printer', 'Monitors': 'monitor', 'Networking': 'wifi', 'Accessories': 'keyboard' };
  var CAT_ORDER = ['Laptops', 'Desktops', 'Monitors', 'Printers & Ink', 'Networking', 'Accessories'];
  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  function loadInventory() {
    if (CFG.inventoryUrl) {
      return fetch(CFG.inventoryUrl).then(function (r) { return r.json(); }).then(function (list) {
        inventory = Array.isArray(list) ? list : []; inventoryDemo = false;
      });
    }
    inventory = (window.TE_SAMPLE_INVENTORY || []).slice(); inventoryDemo = true;
    return Promise.resolve();
  }
  function stockInfo(qty) {
    if (qty <= 0) { return { cls: 'stock-out', text: 'Out of stock' }; }
    if (qty <= 3) { return { cls: 'stock-low', text: 'Low stock: ' + qty + ' left' }; }
    return { cls: 'stock-in', text: 'In stock: ' + qty };
  }
  function imgsOf(p) { return (p.images && p.images.length) ? p.images : (p.image ? [p.image] : []); }
  function itemId(p) { return String(p.id || p.sku); }
  function productCard(p) {
    var st = stockInfo(p.qty), imgs = imgsOf(p);
    var media = imgs.length
      ? '<img src="' + esc(imgs[0]) + '" alt="' + esc(p.name) + '" loading="lazy">'
      : icon(CAT_ICON[p.category] || 'box');
    var extra = imgs.length > 1 ? '<span class="photo-count">' + imgs.length + ' photos</span>' : '';
    return '<article class="product' + (p.qty <= 0 ? ' is-out' : '') + '">' +
      '<div class="product-media" data-view="' + esc(itemId(p)) + '">' + media + extra + '</div>' +
      '<div class="product-body">' +
      '<div class="product-brand">' + esc(p.brand || '') + '</div>' +
      '<h3 class="product-name">' + esc(p.name) + '</h3>' +
      '<p class="product-desc">' + esc(p.description || '') + '</p>' +
      '<div class="product-foot"><span class="price">' + money.format(p.price) + '</span>' +
      '<span class="stock ' + st.cls + '">' + esc(st.text) + '</span></div>' +
      '<button type="button" class="btn btn-ghost product-btn" data-view="' + esc(itemId(p)) + '">' + (p.qty > 0 ? 'View and hold for pickup' : 'View details') + '</button>' +
      '</div></article>';
  }

  /* ------------------------------------------------- item detail + 48 hour hold */
  var HOLD_HOURS = 48;
  var shopRender = null;
  var lastOpener = null;
  function fmtWhen(ts) {
    var d = new Date(ts), h = d.getHours();
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ', ' +
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate() +
      ' at ' + (h % 12 || 12) + ':' + pad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function closeItem() {
    var el = $('#pm-backdrop');
    if (el) { el.parentNode.removeChild(el); document.body.style.overflow = ''; if (lastOpener && lastOpener.focus) { lastOpener.focus(); } }
  }
  function openItem(id) {
    var p = inventory.filter(function (x) { return itemId(x) === id; })[0];
    if (!p) { return; }
    var imgs = imgsOf(p), st = stockInfo(p.qty);
    var el = document.createElement('div');
    el.className = 'pm-backdrop'; el.id = 'pm-backdrop';
    var thumbs = imgs.length > 1 ? '<div class="pm-thumbs">' + imgs.map(function (u, i) {
      return '<button type="button" class="pm-thumb" data-i="' + i + '" aria-label="Photo ' + (i + 1) + ' of ' + imgs.length + '" aria-pressed="' + (i === 0) + '"><img src="' + esc(u) + '" alt=""></button>';
    }).join('') + '</div>' : '';
    el.innerHTML = '<div class="pm" role="dialog" aria-modal="true" aria-labelledby="pm-title" tabindex="-1">' +
      '<div class="pm-grid"><div class="pm-gallery"><div class="pm-main">' +
      (imgs.length ? '<img id="pm-img" src="' + esc(imgs[0]) + '" alt="' + esc(p.name) + '">' : icon(CAT_ICON[p.category] || 'box')) + '</div>' + thumbs + '</div>' +
      '<div class="pm-info"><div class="product-brand">' + esc(p.brand || '') + '</div><h2 id="pm-title">' + esc(p.name) + '</h2>' +
      (p.mfg ? '<p class="pm-mfg">Part number: ' + esc(p.mfg) + '</p>' : '') +
      '<p class="pm-price"><span class="price">' + money.format(p.price) + '</span> <span class="stock ' + st.cls + '">' + esc(st.text) + '</span></p>' +
      '<p>' + esc(p.description || '') + '</p><div id="pm-action"></div></div></div>' +
      '<button type="button" class="btn btn-ghost pm-close" data-close="1">Close</button></div>';
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    var act = $('#pm-action', el);
    function showOffer() {
      if (p.qty > 0) {
        act.innerHTML = '<button type="button" class="btn btn-primary btn-block" id="pm-hold">Hold for pickup</button>' +
          '<p class="hint-line">Free. We keep it for you for ' + HOLD_HOURS + ' hours. You pay when you pick it up at our Warsaw store.</p>';
        $('#pm-hold', el).addEventListener('click', showForm);
      } else {
        act.innerHTML = '<p class="hint-line">This one is out of stock right now. Call us at (804) 456-4500 and we will check the back room.</p>';
      }
    }
    function field(id, label, type, ac, err, hint) {
      return '<div class="field"><label for="' + id + '">' + label + '</label><input type="' + type + '" id="' + id + '" autocomplete="' + ac + '">' +
        (hint ? '<span class="hint">' + hint + '</span>' : '') + '<span class="err">' + err + '</span></div>';
    }
    function showForm() {
      var maxq = Math.min(p.qty, 3), qty = '';
      if (maxq > 1) {
        qty = '<div class="field"><label for="hd-qty">How many</label><select id="hd-qty">';
        for (var i = 1; i <= maxq; i++) { qty += '<option>' + i + '</option>'; }
        qty += '</select></div>';
      }
      act.innerHTML = '<form class="form" id="hd-form" novalidate><h3 class="pm-form-title">Hold this for ' + HOLD_HOURS + ' hours</h3>' +
        '<div class="form-two">' + field('hd-first', 'First name', 'text', 'given-name', 'Required.') + field('hd-last', 'Last name', 'text', 'family-name', 'Required.') + '</div>' +
        field('hd-email', 'Email', 'email', 'email', 'Please enter a valid email address.', 'Your confirmation goes here.') +
        field('hd-phone', 'Phone number', 'tel', 'tel', 'Please enter a phone number with area code.') +
        field('hd-address', 'Address', 'text', 'street-address', 'Please enter your address.', 'Street, town and ZIP.') + qty +
        '<div class="hp" aria-hidden="true"><label for="hd-company">Company</label><input type="text" id="hd-company" tabindex="-1" autocomplete="off"></div>' +
        '<button class="btn btn-primary btn-block" type="submit" id="hd-submit">Place my hold</button>' +
        '<button class="btn btn-ghost btn-block" type="button" id="hd-back">Back</button>' +
        '<p class="form-status" id="hd-status" role="status" aria-live="polite"></p></form>';
      $('#hd-back', el).addEventListener('click', showOffer);
      $('#hd-first', el).focus();
      $$('.field input', el).forEach(function (inp) { inp.addEventListener('input', function () { inp.closest('.field').classList.remove('invalid'); }); });
      $('#hd-form', el).addEventListener('submit', submit);
    }
    function bad(id, cond) { $('#' + id, el).closest('.field').classList.toggle('invalid', cond); return cond; }
    function submit(e) {
      e.preventDefault();
      if ($('#hd-company', el).value) { return; }
      var v = function (id) { return $('#' + id, el).value.trim(); };
      var anyBad = [bad('hd-first', !v('hd-first')), bad('hd-last', !v('hd-last')),
        bad('hd-email', !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v('hd-email'))),
        bad('hd-phone', v('hd-phone').replace(/\D/g, '').length < 10), bad('hd-address', !v('hd-address'))].some(Boolean);
      var status = $('#hd-status', el);
      if (anyBad) { status.className = 'form-status error'; status.textContent = 'Please fix the highlighted fields.'; return; }
      var q = $('#hd-qty', el) ? +$('#hd-qty', el).value : 1;
      var payload = { itemId: itemId(p), mfg: p.mfg || '', qty: q, firstName: v('hd-first'), lastName: v('hd-last'), email: v('hd-email'), phone: v('hd-phone'), address: v('hd-address') };
      var btn = $('#hd-submit', el); btn.disabled = true; status.className = 'form-status'; status.textContent = 'Placing your hold...';
      var send = CFG.holdUrl ? postJSON(CFG.holdUrl, payload) : Promise.resolve({ demo: true });
      send.then(function (res) {
        var until = res && res.expires ? new Date(res.expires).getTime() : Date.now() + HOLD_HOURS * 3600e3;
        p.qty = Math.max(0, p.qty - q);
        if (shopRender) { shopRender(); } initFeatured();
        act.innerHTML = '<div class="sent"><h3>Your hold is placed</h3><p>' + (q > 1 ? q + ' of these are' : 'This is') + ' set aside for ' + esc(payload.firstName) + ' until</p><p class="when">' + esc(fmtWhen(until)) + '</p>' +
          (res && res.emailed === false ? '<p>We could not send the confirmation email, so please write down the time above. ' : '<p>We sent a confirmation to ' + esc(payload.email) + '. ') + 'Bring a photo ID when you pick up at our Warsaw store, 5020 Richmond Rd. Suite\u00a0B. After the hold ends the item goes back on the shelf.</p>' +
          (CFG.holdUrl ? '' : '<p class="demo-sent">Demo only: nothing was saved and no email was sent.</p>') + '</div>';
        var h = act.querySelector('h3'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
      }).catch(function () {
        btn.disabled = false; status.className = 'form-status error';
        status.textContent = 'Sorry, we could not place that hold. Please call (804) 456-4500.';
      });
    }
    showOffer();
    el.addEventListener('click', function (e) {
      if (e.target === el || e.target.closest('[data-close]')) { closeItem(); return; }
      var t = e.target.closest('.pm-thumb');
      if (t) {
        $('#pm-img', el).src = imgs[+t.getAttribute('data-i')];
        $$('.pm-thumb', el).forEach(function (x) { x.setAttribute('aria-pressed', x === t ? 'true' : 'false'); });
      }
    });
    $('.pm', el).focus();
  }
  document.addEventListener('click', function (e) {
    var v = e.target.closest('[data-view]');
    if (v) { lastOpener = v.classList.contains('product-btn') ? v : null; openItem(v.getAttribute('data-view')); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeItem(); } });
  function showDemoNotes() {
    var demo = { inventory: inventoryDemo, booking: !CFG.appointmentUrl, contact: !CFG.contactUrl };
    $$('.demo-note').forEach(function (n) { n.classList.toggle('show', !!demo[n.getAttribute('data-for')]); });
  }

  function initFeatured() {
    var box = $('#home-featured');
    if (!box) { return; }
    var seen = {}, picks = [];
    inventory.forEach(function (p) {
      if (p.qty > 0 && !seen[p.category] && picks.length < 4) { seen[p.category] = true; picks.push(p); }
    });
    box.innerHTML = picks.length ? picks.map(productCard).join('') :
      '<div class="empty" style="grid-column:1/-1">We are stocking the shelves. Call us at (804) 456-4500 to ask what we have on hand.</div>';
  }

  function initShop() {
    var grid = $('#shop-grid');
    if (!grid) { return; }
    var state = { q: '', cat: 'All', sort: 'featured', inStock: true };
    var cats = CAT_ORDER.filter(function (c) { return inventory.some(function (p) { return p.category === c; }); });
    inventory.forEach(function (p) { if (cats.indexOf(p.category) < 0) { cats.push(p.category); } });
    var chipBox = $('#shop-cats');
    chipBox.innerHTML = ['All'].concat(cats).map(function (c) {
      return '<button type="button" class="chip-btn" data-cat="' + esc(c) + '" aria-pressed="' + (c === 'All') + '">' + esc(c) + '</button>';
    }).join('');

    function render() {
      var q = state.q.trim().toLowerCase();
      var list = inventory.filter(function (p) {
        if (state.inStock && p.qty <= 0) { return false; }
        if (state.cat !== 'All' && p.category !== state.cat) { return false; }
        if (q && (p.name + ' ' + (p.brand || '') + ' ' + (p.description || '') + ' ' + p.category).toLowerCase().indexOf(q) < 0) { return false; }
        return true;
      });
      if (state.sort === 'low') { list.sort(function (a, b) { return a.price - b.price; }); }
      if (state.sort === 'high') { list.sort(function (a, b) { return b.price - a.price; }); }
      if (state.sort === 'name') { list.sort(function (a, b) { return a.name.localeCompare(b.name); }); }
      $('#shop-count').textContent = 'Showing ' + list.length + ' of ' + inventory.length + ' items';
      grid.innerHTML = list.length ? list.map(productCard).join('') : !inventory.length ?
        '<div class="empty" style="grid-column:1/-1"><strong>We are stocking the shelves.</strong><br>Nothing is listed online yet. Call us at (804) 456-4500 or stop by and we will show you what we have.</div>' :
        '<div class="empty" style="grid-column:1/-1"><strong>Nothing matches that search.</strong><br>Try a different word, or call us at (804) 456-4500 and we will check the back room.</div>';
    }
    $('#shop-search').addEventListener('input', function (e) { state.q = e.target.value; render(); });
    $('#shop-sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
    $('#shop-instock').addEventListener('change', function (e) { state.inStock = e.target.checked; render(); });
    chipBox.addEventListener('click', function (e) {
      var b = e.target.closest('.chip-btn');
      if (!b) { return; }
      state.cat = b.getAttribute('data-cat');
      $$('.chip-btn', chipBox).forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      render();
    });
    shopRender = render;
    render();
  }

  /* ------------------------------------------------------------ booking */
  function initBooking() {
    var cal = $('#bk-cal');
    if (!cal) { return; }
    var today = startOfDay(new Date());
    var minWeek = mondayOf(today);
    if (today.getDay() === 0 || today.getDay() === 6) { minWeek = addDays(minWeek, 7); }
    var state = { week: minWeek, selected: null, activeDay: 0 };

    var elTitle = $('#bk-week-title'), elPrev = $('#bk-prev'), elNext = $('#bk-next');
    var elTabs = $('#bk-tabs'), elPicked = $('#bk-picked'), elForm = $('#bk-form');
    var elSent = $('#bk-sent'), elStatus = $('#bk-status');

    function pickActiveDay() {
      for (var i = 0; i < 5; i++) {
        var d = addDays(state.week, i);
        if (HOURS.some(function (h) { return isOpen(d, h); })) { state.activeDay = i; return; }
      }
      state.activeDay = 0;
    }

    function render() {
      var days = [0, 1, 2, 3, 4].map(function (i) { return addDays(state.week, i); });
      elTitle.textContent = 'Week of ' + monthDay(days[0]) + ' to ' + monthDay(days[4]);
      elPrev.disabled = state.week.getTime() <= minWeek.getTime();
      elNext.disabled = state.week.getTime() >= addDays(minWeek, MAX_WEEKS_AHEAD * 7).getTime();

      elTabs.innerHTML = days.map(function (d, i) {
        return '<button type="button" role="tab" class="day-tab" data-i="' + i + '" aria-selected="' + (i === state.activeDay) + '">' +
          esc(dayShort(d)) + '<small>' + esc(monthDay(d)) + '</small></button>';
      }).join('');

      cal.innerHTML = days.map(function (d, i) {
        var slots = HOURS.map(function (h) {
          var key = slotKey(d, h);
          var past = slotStart(d, h) <= new Date();
          var open = isOpen(d, h);
          var label = pending[key] ? 'Requested' : (past ? 'Past' : (open ? 'to ' + hourLabel(h + 1) : 'Booked'));
          return '<button type="button" class="slot" data-key="' + key + '" data-d="' + i + '" data-h="' + h + '"' +
            (open ? '' : ' disabled') + ' aria-pressed="' + (state.selected === key) + '"' +
            ' aria-label="' + esc(rangeLabel(d, h) + (open ? '' : ', unavailable')) + '">' +
            esc(hourLabel(h)) + '<small>' + esc(label) + '</small></button>';
        }).join('');
        return '<div class="cal-day' + (i === state.activeDay ? ' active' : '') + '">' +
          '<div class="cal-day-head">' + esc(dayShort(d)) + '<small>' + esc(monthDay(d)) + '</small></div>' + slots + '</div>';
      }).join('');
      updatePicked();
    }

    function selectedParts() {
      if (!state.selected) { return null; }
      var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})/.exec(state.selected);
      return { d: new Date(+m[1], +m[2] - 1, +m[3]), h: +m[4] };
    }
    function updatePicked() {
      var p = selectedParts();
      if (p) {
        elPicked.className = 'picked';
        elPicked.textContent = rangeLabel(p.d, p.h);
      } else {
        elPicked.className = 'picked none';
        elPicked.textContent = 'Pick a time on the calendar to continue.';
      }
    }

    elPrev.addEventListener('click', function () { state.week = addDays(state.week, -7); pickActiveDay(); render(); });
    elNext.addEventListener('click', function () { state.week = addDays(state.week, 7); pickActiveDay(); render(); });
    elTabs.addEventListener('click', function (e) {
      var b = e.target.closest('.day-tab');
      if (!b) { return; }
      state.activeDay = +b.getAttribute('data-i'); render();
    });
    cal.addEventListener('click', function (e) {
      var b = e.target.closest('.slot');
      if (!b || b.disabled) { return; }
      state.selected = b.getAttribute('data-key');
      render();
      elStatus.textContent = '';
    });

    function setInvalid(id, bad) { var f = $('#' + id).closest('.field'); f.classList.toggle('invalid', bad); return bad; }
    elForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if ($('#bk-company').value) { return; } // honeypot
      var phoneDigits = $('#bk-phone').value.replace(/\D/g, '');
      var bad = [
        setInvalid('bk-reason', !$('#bk-reason').value.trim()),
        setInvalid('bk-name', !$('#bk-name').value.trim()),
        setInvalid('bk-address', !$('#bk-address').value.trim()),
        setInvalid('bk-phone', phoneDigits.length < 10),
        setInvalid('bk-email', !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('#bk-email').value.trim()))
      ].some(Boolean);
      if (!state.selected) {
        elStatus.className = 'form-status error';
        elStatus.textContent = 'Please pick a time on the calendar first.';
        return;
      }
      if (bad) { elStatus.className = 'form-status error'; elStatus.textContent = 'Please fix the highlighted fields.'; return; }
      var payload = {
        start: state.selected,
        reason: $('#bk-reason').value.trim(),
        name: $('#bk-name').value.trim(),
        address: $('#bk-address').value.trim(),
        phone: $('#bk-phone').value.trim(),
        email: $('#bk-email').value.trim()
      };
      var btn = $('#bk-submit'); btn.disabled = true; elStatus.className = 'form-status'; elStatus.textContent = 'Sending your request...';
      var send = CFG.appointmentUrl ? postJSON(CFG.appointmentUrl, payload) : Promise.resolve({ demo: true });
      send.then(function (res) {
        var p = selectedParts();
        pending[state.selected] = true;
        $('#bk-sent-when').textContent = rangeLabel(p.d, p.h);
        $('#bk-sent-demo').hidden = !res.demo;
        elForm.hidden = true; elPicked.hidden = true; elSent.hidden = false;
        state.selected = null; render();
        elSent.focus();
      }).catch(function () {
        elStatus.className = 'form-status error';
        elStatus.textContent = 'We could not send that request. Please call (804) 456-4500 and we will book you in.';
      }).then(function () { btn.disabled = false; });
    });
    $('#bk-again').addEventListener('click', function () {
      elForm.reset(); elForm.hidden = false; elPicked.hidden = false; elSent.hidden = true; elStatus.textContent = '';
      $$('.field.invalid', elForm).forEach(function (f) { f.classList.remove('invalid'); });
      updatePicked();
    });

    pickActiveDay();
    render();
    // After the real availability arrives, refresh the grid and hero ticket.
    loadAvailability().then(function () { renderTicket(); pickActiveDay(); render(); });
  }

  /* ------------------------------------------------------------ contact */
  function initContact() {
    var form = $('#ct-form');
    if (!form) { return; }
    var status = $('#ct-status'), sent = $('#ct-sent');
    function setInvalid(id, bad) { $('#' + id).closest('.field').classList.toggle('invalid', bad); return bad; }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if ($('#ct-company').value) { return; }
      var bad = [
        setInvalid('ct-first', !$('#ct-first').value.trim()),
        setInvalid('ct-last', !$('#ct-last').value.trim()),
        setInvalid('ct-phone', $('#ct-phone').value.replace(/\D/g, '').length < 10),
        setInvalid('ct-email', !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('#ct-email').value.trim())),
        setInvalid('ct-reason', !$('#ct-reason').value.trim())
      ].some(Boolean);
      if (bad) { status.className = 'form-status error'; status.textContent = 'Please fix the highlighted fields.'; return; }
      var payload = {
        firstName: $('#ct-first').value.trim(), lastName: $('#ct-last').value.trim(),
        business: $('#ct-business').value.trim(), phone: $('#ct-phone').value.trim(),
        email: $('#ct-email').value.trim(), reason: $('#ct-reason').value.trim()
      };
      var btn = $('#ct-submit'); btn.disabled = true; status.className = 'form-status'; status.textContent = 'Sending...';
      var send = CFG.contactUrl ? postJSON(CFG.contactUrl, payload) : Promise.resolve({ demo: true });
      send.then(function (res) {
        $('#ct-sent-demo').hidden = !res.demo;
        form.hidden = true; sent.hidden = false; sent.focus();
      }).catch(function () {
        status.className = 'form-status error';
        status.textContent = 'That did not send. Please call (804) 456-4500 or email express@codebluetechnology.com.';
      }).then(function () { btn.disabled = false; });
    });
    $('#ct-again').addEventListener('click', function () {
      form.reset(); form.hidden = false; sent.hidden = true; status.textContent = '';
    });
  }

  /* --------------------------------------------------------------- boot */
  showDemoNotes();
  renderTicket();
  initBooking();
  initContact();
  loadAvailability().then(renderTicket);
  loadInventory().then(function () {
    showDemoNotes(); initFeatured(); initShop();
  }).catch(function () {
    var g = $('#shop-grid');
    if (g) { g.innerHTML = '<div class="empty" style="grid-column:1/-1">We could not load the inventory just now. Please call (804) 456-4500.</div>'; }
  });
})();
