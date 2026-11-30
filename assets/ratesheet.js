/* Customer rate sheet page: review the rates, fill in details, accept the terms, sign. No payment step. */
(function () {
  'use strict';
  var root = document.getElementById('rs');
  var token = new URLSearchParams(location.search).get('t') || '';
  var URL_ = (window.TE_CONFIG && window.TE_CONFIG.ratesheetUrl) || '/api/ratesheet.php';
  var ctx = null, busy = false, err = '', sig = false, drawing = false, cv = null, cx = null;
  var F = { first_name: '', last_name: '', business_name: '', email: '', phone: '', addr1: '', addr2: '', city: '', state: 'VA', zip: '', want_copy: false, invoices_emailed: false, agree: false };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function head() { return '<div class="rs-head"><img src="/assets/img/logo-full.png" alt="CodeBlue Technology Express"><span>Rate sheet</span></div>'; }
  function foot() { return '<p class="rs-foot">CodeBlue Technology Express &nbsp;|&nbsp; 5020 Richmond Rd. Suite B, Warsaw, VA &nbsp;|&nbsp; (804) 456-4500</p>'; }
  function shell(inner) { root.innerHTML = '<div class="rs-wrap">' + head() + inner + foot() + '</div>'; }
  function money(n) { return '$' + Number(n).toFixed(2); }
  function f(id, label, type, extra) { return '<div class="rs-f"><label for="' + id + '">' + label + '</label><input id="' + id + '" data-f="' + id + '" type="' + (type || 'text') + '" value="' + esc(F[id]) + '" ' + (extra || '') + '></div>'; }
  function yn(id, q) {
    return '<div class="rs-lbl">' + q + '</div><div class="rs-yn"><label><input type="radio" name="' + id + '" data-yn="' + id + '" value="1"' + (F[id] ? ' checked' : '') + '> Yes</label><label><input type="radio" name="' + id + '" data-yn="' + id + '" value="0"' + (!F[id] ? ' checked' : '') + '> No</label></div>';
  }
  function render() {
    if (!ctx) { return; }
    if (ctx.done) { shell('<div class="rs-card rs-done"><h2>Thank you!</h2><p>Your rate sheet is signed and your account is set up. We look forward to working with you.</p><p>Questions? Call <a href="tel:+18044564500">(804) 456-4500</a>.</p></div>'); return; }
    var biz = ctx.kind === 'Commercial';
    shell((err ? '<p class="rs-err" role="alert" id="rs-err">' + esc(err) + '</p>' : '') +
      '<div class="rs-card"><p class="rs-rate">' + money(ctx.rate) + ' <small>per hour, ' + esc(ctx.label) + ' (' + esc(ctx.kind) + ')</small></p>' +
      '<ul class="rs-list"><li><b>Onsite service:</b> 1-hour minimum, 30-minute increments thereafter.</li><li><b>Remote service:</b> 30-minute minimum, 30-minute increments thereafter.</li>' +
      '<li><b>After-hour emergency support:</b> 2-hour minimum, 1.5x your hourly rate (before 8am and after 5pm).</li><li><b>Holidays:</b> 2-hour minimum, 2x your hourly rate.</li>' +
      '<li><b>Travel:</b> billed for 1 direction only, for distances of 20 miles or more.</li><li><b>Payment terms:</b> per-hour work is invoiced upon completion of the work.</li></ul></div>' +
      '<form id="rs-form" novalidate><div class="rs-card"><h2>Your details</h2>' + f('first_name', 'First name', 'text', 'autocomplete="given-name"') + f('last_name', 'Last name', 'text', 'autocomplete="family-name"') +
      (biz ? f('business_name', 'Business name', 'text', 'autocomplete="organization"') : '') + f('email', 'Email address', 'email', 'autocomplete="email" inputmode="email"') + f('phone', 'Phone number', 'tel', 'autocomplete="tel" inputmode="tel"') +
      f('addr1', 'Street address', 'text', 'autocomplete="address-line1"') + f('addr2', 'Apt / suite (optional)', 'text', 'autocomplete="address-line2"') +
      '<div class="rs-row">' + f('city', 'City', 'text', 'autocomplete="address-level2"') + f('state', 'State', 'text', 'autocomplete="address-level1"') + f('zip', 'ZIP', 'text', 'autocomplete="postal-code" inputmode="numeric"') + '</div></div>' +
      '<div class="rs-card">' + yn('want_copy', 'Email me a copy of this sign up and the terms?') + yn('invoices_emailed', 'Email me copies of my invoices?') + '</div>' +
      '<div class="rs-card"><h2>Terms and signature</h2><div class="rs-legal" tabindex="0">' + esc(ctx.legal) + '</div>' +
      '<label class="rs-agree"><input type="checkbox" id="agree"' + (F.agree ? ' checked' : '') + '><span>' + esc(ctx.checkbox) + '</span></label>' +
      '<div class="rs-lbl" style="margin-bottom:6px">Sign below</div><div class="rs-sig"><canvas id="pad" aria-label="Signature box"></canvas></div>' +
      '<p style="margin:8px 0 0"><button type="button" class="btn-link" id="clear" style="padding:0">Clear signature</button></p></div>' +
      '<button type="submit" class="btn btn-primary btn-block" id="go"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Submitting...' : 'Sign and submit') + '</button></form>');
    pad();
    if (err) { var e = document.getElementById('rs-err'); if (e) { e.scrollIntoView({ block: 'center' }); } }
  }
  function pad() {
    cv = document.getElementById('pad'); if (!cv) { return; }
    var r = window.devicePixelRatio || 1, b = cv.getBoundingClientRect();
    cv.width = b.width * r; cv.height = b.height * r; cx = cv.getContext('2d'); cx.scale(r, r); cx.lineWidth = 2; cx.lineCap = 'round'; cx.strokeStyle = '#00235d'; sig = false;
    function pos(ev) { var q = cv.getBoundingClientRect(), p = ev.touches ? ev.touches[0] : ev; return { x: p.clientX - q.left, y: p.clientY - q.top }; }
    function down(ev) { ev.preventDefault(); drawing = true; var p = pos(ev); cx.beginPath(); cx.moveTo(p.x, p.y); }
    function move(ev) { if (!drawing) { return; } ev.preventDefault(); var p = pos(ev); cx.lineTo(p.x, p.y); cx.stroke(); sig = true; }
    function up() { drawing = false; }
    cv.addEventListener('mousedown', down); cv.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    cv.addEventListener('touchstart', down, { passive: false }); cv.addEventListener('touchmove', move, { passive: false }); cv.addEventListener('touchend', up);
  }
  function problem() {
    if (!F.first_name.trim() || !F.last_name.trim()) { return 'Please enter your first and last name.'; }
    if (ctx.kind === 'Commercial' && !F.business_name.trim()) { return 'Please enter your business name.'; }
    if (!/^\S+@\S+\.\S+$/.test(F.email.trim())) { return 'Please enter a valid email address.'; }
    if (F.phone.replace(/\D/g, '').length < 10) { return 'Please enter a phone number with area code.'; }
    if (!F.addr1.trim() || !F.city.trim() || !F.state.trim() || !F.zip.trim()) { return 'Please enter your full address.'; }
    if (!F.agree) { return 'Please accept the terms to continue.'; }
    if (!sig) { return 'Please sign in the signature box.'; }
    return '';
  }
  root.addEventListener('input', function (e) { var k = e.target.getAttribute('data-f'); if (k) { F[k] = e.target.value; } });
  root.addEventListener('change', function (e) {
    var y = e.target.getAttribute('data-yn'); if (y) { F[y] = e.target.value === '1'; }
    if (e.target.id === 'agree') { F.agree = e.target.checked; }
  });
  root.addEventListener('click', function (e) { if (e.target.id === 'clear' && cx) { cx.clearRect(0, 0, cv.width, cv.height); sig = false; } });
  root.addEventListener('submit', function (e) {
    e.preventDefault(); if (busy) { return; }
    err = problem(); if (err) { render(); return; }
    busy = true; var data = sig ? cv.toDataURL('image/png') : '';
    var body = { t: token, first_name: F.first_name, last_name: F.last_name, business_name: F.business_name, email: F.email, phone: F.phone, addr1: F.addr1, addr2: F.addr2, city: F.city, state: F.state, zip: F.zip,
      want_copy: F.want_copy, invoices_emailed: F.invoices_emailed, agree: F.agree, signature: data };
    render();
    fetch(URL_, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) { busy = false; if (j && j.ok) { ctx.done = true; err = ''; } else { err = (j && j.error) || 'Something went wrong. Please try again or call (804) 456-4500.'; } render(); })
      .catch(function () { busy = false; err = 'Could not reach us. Check your connection and try again.'; render(); });
  });
  if (!token) { root.innerHTML = '<div class="rs-wrap">' + head() + '<p class="rs-err">This link is missing its code. Please use the link from your email.</p></div>'; return; }
  shell('<div class="rs-card">Loading...</div>');
  fetch(URL_ + '?t=' + encodeURIComponent(token), { credentials: 'same-origin' }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
    if (j && j.ok && j.void) { shell('<p class="rs-err">This rate sheet was cancelled. Please contact us at (804) 456-4500.</p>'); return; }
    if (j && j.ok) { ctx = j; F.email = j.email || ''; render(); } else { shell('<p class="rs-err">' + esc((j && j.error) || 'This link is not valid.') + '</p>'); }
  }).catch(function () { shell('<p class="rs-err">Could not load this page. Please try again.</p>'); });
})();
