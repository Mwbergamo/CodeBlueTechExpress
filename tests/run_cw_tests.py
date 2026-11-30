#!/usr/bin/env python3
"""ConnectWise flow tests: ticket creation, SR# notice, approvals, retries, board sync.
Starts the API on :8080 and a Microsoft + ConnectWise mock on :8081. Needs php."""
import json, os, shutil, subprocess, sys, time, datetime, urllib.request, urllib.error, http.cookiejar

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = '/tmp/tetest_cw'
shutil.rmtree(T, ignore_errors=True)
os.makedirs(T + '/te-private')
cfg = """<?php return [
 'tenant_id' => 'tenant-1', 'client_id' => 'client-1', 'client_secret' => 'test-secret',
 'redirect_uri' => 'http://127.0.0.1:8080/api/auth/callback.php',
 'mail_sender' => 'express@codebluetechnology.com',
 'login_base' => 'http://127.0.0.1:8081', 'graph_base' => 'http://127.0.0.1:8081',
 'booking_limit_per_visitor' => 100,
 'cw' => ['company_id' => 'co', 'public_key' => 'pub', 'private_key' => 'priv', 'client_id' => 'cw-client',
          'base_url' => 'http://127.0.0.1:8081', 'board' => 'Express', 'company' => 'TechExpress',
          'status_new' => 'New', 'status_scheduled' => 'Scheduled', 'status_denied' => 'Declined', 'sync_seconds' => 0, 'busy_seconds' => 0],
];"""
open(T + '/te-private/config.php', 'w').write(cfg)
env = dict(os.environ, TE_PRIVATE_DIR=T + '/te-private', MOCK_DIR=T)
procs = [subprocess.Popen(['php', '-d', 'opcache.enable=0', '-d', 'opcache.enable_cli=0', '-S', '127.0.0.1:8080', '-t', ROOT], env=env, stdout=subprocess.DEVNULL, stderr=open(T + '/app.err', 'w')),
         subprocess.Popen(['php', '-S', '127.0.0.1:8081', ROOT + '/tests/mock_ms.php'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
time.sleep(1.2)

fails = 0
def check(name, cond, extra=''):
    global fails
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)))
    if not cond: fails += 1

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
def client():
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()), NoRedirect)
def call(op, method, path, data=None, headers=None, base='http://127.0.0.1:8080'):
    h = dict(headers or {}); body = None
    if data is not None: body = json.dumps(data).encode(); h['Content-Type'] = 'application/json'
    try:
        r = op.open(urllib.request.Request(base + path, data=body, method=method, headers=h)); code, raw, hd = r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        code, raw, hd = e.code, e.read(), e.headers
    try: js = json.loads(raw)
    except Exception: js = raw
    return code, js, hd
def mails():
    p = T + '/mail.log'
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []
def subjects(): return [m['req']['message']['subject'] for m in mails()]
def tickets():
    p = T + '/cw-tickets.json'
    return {int(k): v for k, v in json.load(open(p)).items()} if os.path.exists(p) else {}
def edit_tickets(fn):
    t = json.load(open(T + '/cw-tickets.json')); fn(t); json.dump(t, open(T + '/cw-tickets.json', 'w'))
def nwd(n):
    d = datetime.date.today() + datetime.timedelta(days=n)
    while d.weekday() > 4: d += datetime.timedelta(days=1)
    return d
def down(on):
    f = T + '/cw_down'
    if on: open(f, 'w').write('x')
    elif os.path.exists(f): os.remove(f)

pub = client(); staff = client()
D1, D2, D3, D4 = nwd(3), nwd(5), nwd(7), nwd(9)
n = [0]
def book(day, hour, name):
    n[0] += 1
    return call(pub, 'POST', '/api/appointments.php', dict(start=f'{day}T{hour:02d}:00', reason='Needs help', name=name, address='1 Main St, Warsaw, VA',
                                                         phone='(804) 555-0100', email=f'u{n[0]}@example.com'),
                headers={'CF-Connecting-IP': f'10.0.0.{n[0]}'})
def state():
    c, st, _ = call(staff, 'GET', '/api/manager.php'); return st if c == 200 else {'appts': [], '_code': c}
def find(st, name):
    r = [a for a in st['appts'] if a['name'] == name]; return r[0] if r else None

try:
    # sign in as staff
    c, _, h = call(staff, 'GET', '/api/auth/login.php')
    c, _, h = call(staff, 'GET', h['Location'].replace('http://127.0.0.1:8081', ''), base='http://127.0.0.1:8081')
    c, _, _ = call(staff, 'GET', h['Location'].replace('http://127.0.0.1:8080', ''))
    check('staff signed in', c == 302)
    H = {'X-CSRF-Token': state()['csrf']}
    def act(body): return call(staff, 'POST', '/api/manager.php', body, H)

    # 1. a website request becomes a ticket and an SR# notice
    c, js, _ = book(D1, 11, 'Linda Carter')
    check('booking accepted', c == 200, (c, js))
    t = tickets()
    tk = t.get(50100, {})
    check('ticket created on the Express board with the key phrase, name and time',
          tk.get('summary', '').startswith('Express Scheduling Request - Linda Carter - ') and '11:00 AM' in tk.get('summary', '') and tk['board']['id'] == 7, tk.get('summary'))
    check('ticket carries the customer contact details', tk.get('contactEmailAddress') == 'u1@example.com' and tk.get('contactName') == 'Linda Carter', tk)
    check('notice emailed to express@ with the exact subject',
          'SR#50100 - Express Scheduling Request' in subjects() and
          any(m['req']['message']['toRecipients'][0]['emailAddress']['address'] == 'express@codebluetechnology.com' for m in mails()), subjects())
    st = state(); linda = find(st, 'Linda Carter')
    check('console shows the SR number and ConnectWise is on', linda and linda['sr'] == 50100 and linda['cwWait'] is False and st['cwOn'] is True, linda)

    # 2. Approved -> Scheduled
    c, js, _ = act({'action': 'confirm', 'id': linda['id'], 'subject': 'Confirmed', 'body': 'See you then.'})
    check('approve succeeds without warning', c == 200 and js.get('warning') is None, (c, js.get('warning')))
    tk = tickets()[50100]
    check('ticket moved to Scheduled', tk['status']['name'] == 'Scheduled', tk['status'])
    check('ticket note records who approved', any('Approved by Test Tech' in x for x in tk['notes']), tk['notes'])

    # 3. deny -> Declined
    book(D1, 11, 'Tom Gray'); st = state(); tom = find(st, 'Tom Gray')
    c, js, _ = act({'action': 'deny', 'id': tom['id'], 'subject': 'About your request', 'body': 'Sorry.'})
    check('deny moves the ticket to Declined', c == 200 and tickets()[tom['sr']]['status']['name'] == 'Declined', (c, js))

    # 4. ConnectWise down when the customer books: request kept, flagged, approval blocked, then healed
    down(True)
    c, js, _ = book(D2, 12, 'Zed Waiting')
    check('booking still saved while ConnectWise is down', c == 200, (c, js))
    check('staff alerted that it is not in ConnectWise', any(s.startswith('ACTION:') for s in subjects()), subjects())
    st = state(); zed = find(st, 'Zed Waiting')
    check('console shows it as waiting for ConnectWise, with a warning', zed and zed['cwWait'] is True and zed['sr'] is None and st.get('cwWarning'), (zed, st.get('cwWarning')))
    c, js, _ = act({'action': 'confirm', 'id': zed['id'], 'subject': 's', 'body': 'b'})
    check('cannot approve until the ticket exists (409)', c == 409, (c, js))
    down(False)
    st = state(); zed = find(st, 'Zed Waiting')
    check('sync creates the missing ticket once ConnectWise is back', zed and zed['sr'] and zed['cwWait'] is False and not st.get('cwWarning'), (zed, st.get('cwWarning')))
    check('and sends its SR# notice', f"SR#{zed['sr']} - Express Scheduling Request" in subjects(), subjects())
    c, js, _ = act({'action': 'confirm', 'id': zed['id'], 'subject': 'Confirmed', 'body': 'ok'})
    check('approval works after healing', c == 200 and tickets()[zed['sr']]['status']['name'] == 'Scheduled', (c, js))

    # 5. ConnectWise down at approval: customer told, local state kept, update retried later
    book(D2, 13, 'Amy Retry'); amy = find(state(), 'Amy Retry')
    down(True)
    c, js, _ = act({'action': 'confirm', 'id': amy['id'], 'subject': 'Confirmed', 'body': 'ok'})
    a2 = [a for a in js['appts'] if a['name'] == 'Amy Retry'][0] if c == 200 else {}
    check('approval stands, with a warning, when ConnectWise is down', c == 200 and a2.get('status') == 'confirmed' and js.get('warning'), (c, js.get('warning')))
    check('ticket not yet updated', tickets()[amy['sr']]['status']['name'] == 'New')
    down(False)
    state()
    tk = tickets()[amy['sr']]
    check('queued update is applied on the next sync (Scheduled + note)', tk['status']['name'] == 'Scheduled' and any('Approved by' in x for x in tk['notes']), tk)
    state()
    check('queued update is not repeated', sum('Approved by' in x for x in tickets()[amy['sr']]['notes']) == 1)

    # 6. ticket leaves the Express board -> request disappears and the seat is freed
    book(D3, 11, 'Bob Moved'); bob = find(state(), 'Bob Moved')
    edit_tickets(lambda t: t[str(bob['sr'])].update(board={'id': 99}))
    st = state()
    check('request hidden after its ticket leaves the board', find(st, 'Bob Moved') is None)
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={D3}&to={D3}')
    check('and the seat is free again', f'{D3}T11:00' not in js, js)

    # 7. ticket closed in ConnectWise
    book(D3, 12, 'Cy Closed'); book(D3, 13, 'Di Done')
    st = state(); cy, di = find(st, 'Cy Closed'), find(st, 'Di Done')
    act({'action': 'confirm', 'id': di['id'], 'subject': 'Confirmed', 'body': 'ok'})
    def close(t):
        for x in (cy, di): t[str(x['sr'])].update(status={'id': 3, 'name': 'Closed'}, closedFlag=True)
    edit_tickets(close)
    st = state()
    check('closed unapproved ticket shows as denied; closed approved one as completed',
          find(st, 'Cy Closed')['status'] == 'denied' and find(st, 'Di Done')['status'] == 'completed', (find(st, 'Cy Closed'), find(st, 'Di Done')))

    # 8. reschedule rewrites the ticket
    book(D4, 11, 'Eve Moved'); eve = find(state(), 'Eve Moved')
    c, js, _ = act({'action': 'reschedule', 'id': eve['id'], 'day': D4.isoformat(), 'hour': 14, 'subject': 'New time', 'body': 'Moved.'})
    tk = tickets()[eve['sr']]
    check('reschedule updates the ticket summary and note', c == 200 and '2:00 PM' in tk['summary'] and any('Moved by' in x for x in tk['notes']), (c, tk.get('summary'), tk.get('notes')))
    check('ticket summary keeps the key phrase', tk['summary'].startswith('Express Scheduling Request'))

    # 9. duplicate protection: one ticket per request
    c, js, _ = book(D4, 15, 'Una Once')
    n_before = len(tickets())
    state(); state(); state()
    check('repeated syncs never create duplicate tickets', len(tickets()) == n_before)

    # 10. bad ConnectWise credentials: request still saved
    open(T + '/te-private/config.php', 'w').write(cfg.replace("'priv'", "'wrong'"))
    c, js, _ = book(D4, 12, 'Vic Nocreds')
    check('booking survives bad ConnectWise credentials', c == 200, (c, js))
    open(T + '/te-private/config.php', 'w').write(cfg)

    # ---- 11. technician roster: seats come from ConnectWise dispatch calendars ----
    def entries(): 
        f = T + '/cw-entries.json'
        return json.load(open(f)) if os.path.exists(f) else []
    def add_entry(member, day, hour, mins=60, eid=None):
        es = entries()
        ny = datetime.datetime.combine(day, datetime.time(hour, 0))
        # tests run with the same America/New_York offset PHP uses; compute UTC via zoneinfo
        from zoneinfo import ZoneInfo
        s_ = ny.replace(tzinfo=ZoneInfo('America/New_York')).astimezone(datetime.timezone.utc)
        e_ = s_ + datetime.timedelta(minutes=mins)
        es.append({'id': 7000 + len(es), 'member': {'id': member}, 'objectId': 1, 'dateStart': s_.strftime('%Y-%m-%dT%H:%M:%SZ'), 'dateEnd': e_.strftime('%Y-%m-%dT%H:%M:%SZ'), 'doneFlag': False})
        json.dump(es, open(T + '/cw-entries.json', 'w'))
    R1, R2, R3 = nwd(11), nwd(13), nwd(15)
    # no roster yet: manual capacity (default 2) still rules
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R1}&to={R1}')
    check('before any roster, nothing is blocked on an empty day', c == 200 and js == [], js)
    c, js, _ = act({'action': 'members'})
    check('members list loads from ConnectWise', c == 200 and [m['name'] for m in js['members']] == ['Alex Roberts', 'Bea Chen', 'Cal Diaz'], (c, js.get('error')))
    c, js, _ = act({'action': 'savetechs', 'ids': [11, 12, 999]})
    check('cannot select someone who is not an active member', c == 400, (c, js))
    c, js, _ = act({'action': 'savetechs', 'ids': [11, 12]})
    check('roster saved', c == 200 and [t['name'] for t in js['techs']] == ['Alex Roberts', 'Bea Chen'] and js['techMode'] is True, (c, js.get('techs')))
    check('console gets seats per hour', js['hourCap'].get(f'{R1}|11') == 2, js['hourCap'].get(f'{R1}|11'))

    # a dispatch entry makes that technician busy at that hour only
    add_entry(11, R1, 11)
    st = state()
    check('one technician busy leaves one seat', st['hourCap'][f'{R1}|11'] == 1 and st['hourCap'][f'{R1}|12'] == 2, (st['hourCap'][f'{R1}|11'], st['hourCap'][f'{R1}|12']))
    add_entry(12, R1, 12, 30)
    add_entry(11, R1, 12, 30)
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R1}&to={R1}')
    check('everyone busy closes that hour on the public calendar (any overlap counts)', f'{R1}T12:00' in js and f'{R1}T11:00' not in js, js)
    c, js, _ = book(R1, 12, 'Full Hour')
    check('and a visitor cannot book it', c == 409, (c, js))
    c, js, _ = book(R1, 11, 'Rae Roster')
    check('the free seat can be booked', c == 200, (c, js))
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R1}&to={R1}')
    check('then that hour is full', f'{R1}T11:00' in js, js)

    # confirm needs a technician who is free
    rae = find(state(), 'Rae Roster')
    c, js, _ = act({'action': 'freetechs', 'id': rae['id'], 'day': R1.isoformat(), 'hour': 11})
    check('confirm dialog lists only free technicians', c == 200 and [t['name'] for t in js['free']] == ['Bea Chen'], (c, js.get('free')))
    c, js, _ = act({'action': 'confirm', 'id': rae['id'], 'subject': 'Confirmed', 'body': 'ok'})
    check('confirm without choosing a technician is refused', c == 409, (c, js))
    c, js, _ = act({'action': 'confirm', 'id': rae['id'], 'tech': 11, 'subject': 'Confirmed', 'body': 'ok'})
    check('cannot pick a technician who is busy then', c == 409, (c, js))
    c, js, _ = act({'action': 'confirm', 'id': rae['id'], 'tech': 12, 'subject': 'Confirmed', 'body': 'ok'})
    rae = find(js, 'Rae Roster') if c == 200 else {}
    check('confirm with a free technician works and records who', c == 200 and rae['tech']['name'] == 'Bea Chen' and rae['tech']['onCalendar'] is True, (c, rae))
    es = [e for e in entries() if e['objectId'] == rae.get('sr')]
    check('a dispatch entry exists for that technician and ticket, one hour', len(es) == 1 and es[0]['member']['id'] == 12 and
          datetime.datetime.fromisoformat(es[0]['dateEnd'].replace('Z', '+00:00')) - datetime.datetime.fromisoformat(es[0]['dateStart'].replace('Z', '+00:00')) == datetime.timedelta(hours=1), es)
    st = state()
    check('the confirmed visit is not counted twice (1 seat, 1 booked)', st['hourCap'][f'{R1}|11'] == 1 and len([a for a in st['appts'] if a['day'] == R1.isoformat() and a['hour'] == 11 and a['status'] == 'confirmed']) == 1, st['hourCap'][f'{R1}|11'])
    check('ticket note records the assignment', any('Assigned to Bea Chen' in x for x in tickets()[rae['sr']]['notes']), tickets()[rae['sr']]['notes'])

    # reschedule keeps the same technician and moves the entry; blocked if they are busy then
    add_entry(12, R1, 14)
    c, js, _ = act({'action': 'reschedule', 'id': rae['id'], 'day': R1.isoformat(), 'hour': 14, 'subject': 's', 'body': 'b'})
    check("cannot move to an hour when their technician is busy", c == 409 and 'Bea Chen' in js.get('error', ''), (c, js.get('error')))
    c, js, _ = act({'action': 'reschedule', 'id': rae['id'], 'day': R1.isoformat(), 'hour': 15, 'subject': 's', 'body': 'b'})
    mine = [e for e in entries() if e['id'] == es[0]['id']][0]
    check('moving updates the same dispatch entry', c == 200 and mine['dateStart'] != es[0]['dateStart'] and len(entries()) == len([1 for _ in entries()]), (c, js.get('error')))
    check('and does not create a second entry', len([e for e in entries() if e['objectId'] == rae['sr']]) == 1)

    # finish early shortens the entry and marks it done, freeing the technician
    c, js, _ = act({'action': 'finish', 'id': rae['id'], 'at': 30})
    mine = [e for e in entries() if e['id'] == es[0]['id']][0]
    s_ = datetime.datetime.fromisoformat(mine['dateStart'].replace('Z', '+00:00')); e_ = datetime.datetime.fromisoformat(mine['dateEnd'].replace('Z', '+00:00'))
    check('finishing early shortens the dispatch entry and marks it done', c == 200 and e_ - s_ == datetime.timedelta(minutes=30) and mine['doneFlag'] is True, (c, mine))

    # ConnectWise down: roster seats come from the last known calendars; nothing crashes
    down(True)
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R1}&to={R1}')
    check('public calendar still answers while ConnectWise is down', c == 200 and isinstance(js, list), (c, js))
    down(False)

    # a day closed by hand stays closed in roster mode
    act({'action': 'capacity', 'days': [R3.isoformat()], 'cap': 0})
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R3}&to={R3}')
    check('a day set to closed is closed even with free technicians', len(js) == 5, js)
    act({'action': 'openday', 'days': [R3.isoformat()]})
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={R3}&to={R3}')
    check('and reopens when reopened', js == [], js)

    # removing everyone from the roster returns to manual capacity
    c, js, _ = act({'action': 'savetechs', 'ids': []})
    check('empty roster turns technician mode off', c == 200 and js['techMode'] is False and js['techs'] == [], (c, js.get('techMode')))
finally:
    for p in procs: p.terminate()
    err = open(T + '/app.err').read()
    if any(w in err for w in ('Fatal', 'Warning', 'Deprecated', 'Notice')):
        print('PHP messages:\n' + err[-1500:]); fails += 1
print('\n%d failure(s)' % fails)
sys.exit(1 if fails else 0)
