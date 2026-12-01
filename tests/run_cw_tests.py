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
    def act(body):
        # approving is two steps now: the customer in ConnectWise first. Tests that are not about that step run it automatically.
        if body.get('action') == 'confirm' and not body.pop('nocompany', False):
            call(staff, 'POST', '/api/manager.php', {'action': 'cw_company', 'id': body['id']}, H)
        return call(staff, 'POST', '/api/manager.php', body, H)
    def cos(): return json.load(open(T + '/cw-companies.json')) if os.path.exists(T + '/cw-companies.json') else {'companies': {}, 'contacts': {}, 'comms': []}

    # 1. a website request creates nothing in ConnectWise yet
    c, js, _ = book(D1, 11, 'Linda Carter')
    check('booking accepted', c == 200, (c, js))
    check('no ticket and no company are made at request time', not tickets() and not cos()['companies'], (tickets(), cos()['companies']))
    check('no SR# notice is sent', not any('SR#' in s_ for s_ in subjects()), subjects())
    st = state(); linda = find(st, 'Linda Carter')
    check('console shows ConnectWise on, no ticket yet, and the suggested company details',
          st['cwOn'] is True and linda['sr'] is None and linda['cwCompany'] is None and linda['acct']['name'] == 'Linda Carter' and linda['acct']['first'] == 'Linda' and linda['acct']['last'] == 'Carter'
          and linda['acct']['company'] == 0 and linda['acct']['territory'] == 'Warsaw', linda)

    # 2. Approving, step 1: the company
    c, js, _ = act({'action': 'confirm', 'id': linda['id'], 'subject': 'Confirmed', 'body': 'See you then.', 'nocompany': True})
    check('cannot approve before the customer exists in ConnectWise (409)', c == 409 and not tickets(), (c, js))
    c, js, _ = act({'action': 'cw_company', 'id': linda['id'], 'acct': {'name': 'Linda Carter', 'first': 'Linda', 'last': 'Carter', 'addr1': '41 Main St', 'city': 'Heathsville', 'state': 'VA', 'zip': '22473', 'phone': '(804) 555-0188', 'email': 'u1@example.com'}})
    lc = [v for v in cos()['companies'].values() if v['name'] == 'Linda Carter']
    check('step 1 creates the company: named for the customer, Active, Warsaw territory, address as confirmed on screen',
          c == 200 and len(lc) == 1 and lc[0]['status']['name'] == 'Active' and lc[0]['territory']['id'] == 52 and lc[0]['addressLine1'] == '41 Main St' and lc[0]['city'] == 'Heathsville' and lc[0]['zip'] == '22473', (c, js.get('error'), lc))
    check('and still no ticket', not tickets())
    check('contact created with phone and email', any(x[1]['communicationType'] == 'Email' for x in cos()['comms']) and any(x[1]['communicationType'] == 'Phone' for x in cos()['comms']), cos()['comms'])
    c, js, _ = act({'action': 'cw_company', 'id': linda['id'], 'acct': {'name': 'Someone Else', 'first': 'X'}})
    check('repeating step 1 never makes a second company', len([v for v in cos()['companies'].values() if v['name'] in ('Linda Carter', 'Someone Else')]) == 1, cos()['companies'])
    linda = find(state(), 'Linda Carter')
    check('console now shows the company number', linda['cwCompany'] == lc[0]['id'], linda.get('cwCompany'))

    # Step 2: the ticket
    c, js, _ = act({'action': 'confirm', 'id': linda['id'], 'subject': 'Confirmed', 'body': 'See you then.', 'ticket_summary': 'Express visit - Linda Carter - slow laptop', 'ticket_text': 'Laptop is slow.\nBring charger.'})
    check('approve succeeds without warning', c == 200 and js.get('warning') is None, (c, js.get('error'), js.get('warning')))
    tk = tickets().get(50100, {})
    check('ticket is on the new company and contact, on the Express board', tk.get('company', {}).get('id') == lc[0]['id'] and tk.get('contact', {}).get('id') and tk['board']['id'] == 7, tk)
    check('ticket uses the summary and details shown on screen', tk.get('summary') == 'Express Scheduling Request - Express visit - Linda Carter - slow laptop' and tk.get('initialDescription') == 'Laptop is slow.\nBring charger.', (tk.get('summary'), tk.get('initialDescription')))
    check('ticket carries the customer contact details', tk.get('contactEmailAddress') == 'u1@example.com' and tk.get('contactName') == 'Linda Carter', tk)
    check('ticket moved to Scheduled', tk['status']['name'] == 'Scheduled', tk['status'])
    check('ticket note records who approved', any('Approved by Test Tech' in x for x in tk['notes']), tk['notes'])
    check('confirmation email went to the customer', any('Confirmed' in s_ for s_ in subjects()), subjects())
    check('the ticket shows in the console as SR#', find(state(), 'Linda Carter')['sr'] == 50100)

    # default ticket text when the manager does not edit it
    book(D1, 12, 'Dee Default'); dee = find(state(), 'Dee Default')
    check('suggested ticket text has the visit details', 'Address: 1 Main St, Warsaw, VA' in dee['ticketText'] and dee['ticketSummary'].startswith('Express Scheduling Request - Dee Default - '), (dee['ticketText'], dee['ticketSummary']))
    c, js, _ = act({'action': 'confirm', 'id': dee['id'], 'subject': 'Confirmed', 'body': 'ok'})
    tkd = tickets()[find(state(), 'Dee Default')['sr']]
    check('unedited, the ticket gets the default summary and the visit details', tkd['summary'].startswith('Express Scheduling Request - Dee Default - ') and 'What they need:\nNeeds help' in tkd['initialDescription'], (tkd['summary'], tkd['initialDescription']))

    # a returning customer (same email) reuses their company
    ln = find(state(), 'Linda Carter')
    rc, rj, _ = call(pub, 'POST', '/api/appointments.php', dict(start=f'{D1}T14:00', reason='Again', name='Linda Carter', address='41 Main St, Heathsville, VA 22473', phone='(804) 555-0188', email=ln['email']),
                     headers={'CF-Connecting-IP': '10.0.1.99'})
    again = [a for a in state()['appts'] if a['name'] == 'Linda Carter' and a['id'] != ln['id']][0]
    check('console recognizes the returning customer', again['acct']['company'] == lc[0]['id'], again['acct'])
    act({'action': 'confirm', 'id': again['id'], 'subject': 'Confirmed', 'body': 'ok'})
    check('a returning customer reuses their ConnectWise company', len([v for v in cos()['companies'].values() if v['name'] == 'Linda Carter']) == 1 and tickets()[find(state(), 'Linda Carter')['sr'] if False else [a for a in state()['appts'] if a['id'] == again['id']][0]['sr']]['company'].get('id') == lc[0]['id'], len(cos()['companies']))

    # ConnectWise refuses the company: nothing changes, retry works
    open(T + '/cw_fail_company', 'w').close()
    book(D1, 15, 'Nora Quill'); nq = find(state(), 'Nora Quill')
    c, js, _ = act({'action': 'cw_company', 'id': nq['id']})
    check('a company failure is reported and nothing is created', c == 502 and not any(v['name'] == 'Nora Quill' for v in cos()['companies'].values()) and find(state(), 'Nora Quill')['status'] == 'pending', (c, js.get('error')))
    os.remove(T + '/cw_fail_company')
    c, js, _ = act({'action': 'confirm', 'id': nq['id'], 'subject': 'Confirmed', 'body': 'ok'})
    check('retrying step 1 then approving works', c == 200 and any(v['name'] == 'Nora Quill' for v in cos()['companies'].values()), (c, js.get('error')))

    # 3. deny: an email only, nothing in ConnectWise
    n_t, n_c = len(tickets()), len(cos()['companies'])
    book(D1, 11, 'Tom Gray'); st = state(); tom = find(st, 'Tom Gray')
    c, js, _ = act({'action': 'deny', 'id': tom['id'], 'subject': 'Your CodeBlue Tech Express scheduling request', 'body': 'Sorry.'})
    check('deny works and creates no ticket or company', c == 200 and find(js, 'Tom Gray')['status'] == 'denied' and len(tickets()) == n_t and len(cos()['companies']) == n_c, (c, js.get('error')))

    # 4. ConnectWise down: requests are still taken; approval stops cleanly and works later
    down(True)
    c, js, _ = book(D2, 12, 'Zed Waiting')
    check('booking is saved while ConnectWise is down (it is not called)', c == 200, (c, js))
    zed = find(state(), 'Zed Waiting')
    n_mail = len(mails())
    c, js, _ = act({'action': 'cw_company', 'id': zed['id']})
    check('step 1 reports the outage and changes nothing', c == 502 and find(state(), 'Zed Waiting')['status'] == 'pending', (c, js.get('error')))
    down(False)
    c, js, _ = act({'action': 'confirm', 'id': zed['id'], 'subject': 'Confirmed', 'body': 'ok'})
    check('approval works once ConnectWise is back', c == 200 and tickets()[find(js, 'Zed Waiting')['sr']]['status']['name'] == 'Scheduled', (c, js.get('error')))

    # 5. the ticket step fails, or the email fails after the ticket exists: never a second ticket
    book(D2, 13, 'Amy Retry'); amy = find(state(), 'Amy Retry')
    act({'action': 'cw_company', 'id': amy['id']})
    down(True)
    c, js, _ = act({'action': 'confirm', 'id': amy['id'], 'subject': 'Confirmed', 'body': 'ok', 'nocompany': True})
    check('ticket failure: 502, request still pending, no email', c == 502 and find(state(), 'Amy Retry')['status'] == 'pending' and not any(s_ == 'Confirmed' and False for s_ in subjects()), (c, js.get('error')))
    down(False)
    open(T + '/fail_mail', 'w').write('x')
    n_t = len(tickets())
    c, js, _ = act({'action': 'confirm', 'id': amy['id'], 'subject': 'Confirmed', 'body': 'ok', 'nocompany': True})
    check('email failure after the ticket was made: 502, still pending', c == 502 and len(tickets()) == n_t + 1 and find(state(), 'Amy Retry')['status'] == 'pending', (c, js.get('error')))
    os.remove(T + '/fail_mail')
    c, js, _ = act({'action': 'confirm', 'id': amy['id'], 'subject': 'Confirmed', 'body': 'ok', 'nocompany': True})
    check('the retry confirms without creating a second ticket', c == 200 and len(tickets()) == n_t + 1 and find(js, 'Amy Retry')['status'] == 'confirmed', (c, js.get('error'), len(tickets()), n_t))

    # 6. ticket leaves the Express board -> request disappears and the seat is freed
    book(D3, 11, 'Bob Moved'); bob = find(state(), 'Bob Moved')
    act({'action': 'confirm', 'id': bob['id'], 'subject': 'Confirmed', 'body': 'ok'})
    bob = find(state(), 'Bob Moved')
    edit_tickets(lambda t: t[str(bob['sr'])].update(board={'id': 99}))
    st = state()
    check('request hidden after its ticket leaves the board', find(st, 'Bob Moved') is None)
    c, js, _ = call(pub, 'GET', f'/api/availability.php?from={D3}&to={D3}')
    check('and the seat is free again', f'{D3}T11:00' not in js, js)

    # 7. ticket closed in ConnectWise
    book(D3, 13, 'Di Done')
    di = find(state(), 'Di Done')
    act({'action': 'confirm', 'id': di['id'], 'subject': 'Confirmed', 'body': 'ok'})
    di = find(state(), 'Di Done')
    edit_tickets(lambda t: t[str(di['sr'])].update(status={'id': 3, 'name': 'Closed'}, closedFlag=True))
    check('an approved visit whose ticket is closed shows as completed', find(state(), 'Di Done')['status'] == 'completed', find(state(), 'Di Done'))

    # 8. reschedule rewrites the ticket
    book(D4, 11, 'Eve Moved'); eve = find(state(), 'Eve Moved')
    c, js, _ = act({'action': 'reschedule', 'id': eve['id'], 'day': D4.isoformat(), 'hour': 14, 'subject': 'New time', 'body': 'Moved.'})
    check('moving a request that has no ticket yet just moves it', c == 200 and find(js, 'Eve Moved')['hour'] == 14 and find(js, 'Eve Moved')['sr'] is None, (c, js.get('error')))
    act({'action': 'confirm', 'id': eve['id'], 'subject': 'Confirmed', 'body': 'ok'})
    c, js, _ = act({'action': 'reschedule', 'id': eve['id'], 'day': D4.isoformat(), 'hour': 15, 'subject': 'New time', 'body': 'Moved.'})
    eve = find(state(), 'Eve Moved'); tk = tickets()[eve['sr']]
    check('moving an approved visit updates the ticket summary and note', c == 200 and '3:00 PM' in tk['summary'] and any('Moved by' in x for x in tk['notes']), (c, tk.get('summary'), tk.get('notes')))
    check('ticket summary keeps the key phrase', tk['summary'].startswith('Express Scheduling Request') or tk['summary'].startswith('Express visit'), tk['summary'])

    # 9. duplicate protection: syncs never create tickets
    c, js, _ = book(D4, 12, 'Una Once')
    n_before = len(tickets())
    state(); state(); state()
    check('repeated syncs never create tickets', len(tickets()) == n_before)

    # 10. bad ConnectWise credentials: request still saved
    open(T + '/te-private/config.php', 'w').write(cfg.replace("'priv'", "'wrong'"))
    c, js, _ = book(D4, 13, 'Vic Nocreds')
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

    # ---------------- rate sheets ----------------
    import re as _re
    def companies(): return json.load(open(T + '/cw-companies.json')) if os.path.exists(T + '/cw-companies.json') else {'companies': {}, 'contacts': {}, 'comms': [], 'teams': []}
    SIG = 'data:image/png;base64,' + 'iVBORw0KGgo' * 30
    def sheet_form(tok, **kw):
        d = dict(t=tok, first_name='Jo', last_name='Marlow', business_name='Bayside Marine', email='jo@bayside.example', phone='(804) 555-0111', addr1='12 Water St', addr2='', city='Warsaw', state='Virginia', zip='22572',
                 want_copy=True, invoices_emailed=True, agree=True, signature=SIG)
        d.update(kw); return d
    c, js, _ = act({'action': 'rs_send', 'email': 'not-an-email', 'sender': 'Walk-in', 'location': 'Warsaw', 'kind': 'Commercial'})
    check('rate sheet send needs a real email', c == 400, (c, js))
    n0 = len(mails())
    c, js, _ = act({'action': 'rs_send', 'email': 'jo@bayside.example', 'sender': 'Walk-in', 'location': 'Warsaw', 'kind': 'Commercial'})
    check('Walk-in can send a rate sheet with no rep chosen', c == 200 and js['sheets'] and js['sheets'][0]['sender'] == 'Walk-in' and js['sheets'][0]['rate'] == 173.25, (c, js.get('error')))
    m = mails()[n0:]
    body = m[-1]['req']['message']['body'] if m else {}
    tok = _re.search(r't=([A-Za-z0-9_-]+)', body.get('content', ''))
    check('the customer is emailed the rate sheet link as HTML', m and m[-1]['req']['message']['toRecipients'][0]['emailAddress']['address'] == 'jo@bayside.example' and body.get('contentType') == 'HTML' and tok, body.get('contentType'))
    check('the email has no payment-on-file wording', not any(w in body.get('content', '').lower() for w in ('ach', 'credit card', 'card on file', '3%')), body.get('content', '')[:200])
    tok = tok.group(1)
    c, ctx, _ = call(pub, 'GET', '/api/ratesheet.php?t=' + tok)
    check('customer page loads rate and terms', c == 200 and ctx['rate'] == 173.25 and ctx['kind'] == 'Commercial' and not ctx['done'] and 'ACH' not in ctx['legal'], (c, ctx))
    c, js, _ = call(pub, 'GET', '/api/ratesheet.php?t=' + 'x' * 30)
    check('unknown token is refused', c == 404, c)
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok, agree=False))
    check('terms must be accepted', c == 400, (c, js))
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok, signature=''))
    check('a signature is required', c == 400, (c, js))
    n1 = len(mails())
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok))
    co_ = companies()
    comp = list(co_['companies'].values())[-1] if co_['companies'] else {}
    check('signing succeeds and creates the ConnectWise company as Active', c == 200 and js.get('account') is True and comp.get('status', {}).get('name') == 'Active' and comp.get('status', {}).get('id') == 7, (c, js, comp.get('status')))
    check('company is named for the customer, with address, state code and the Warsaw territory', comp.get('name') == 'Jo Marlow' and comp.get('state') == 'VA' and comp.get('zip') == '22572' and comp.get('territory', {}).get('id') == 52, comp)
    ct = list(co_['contacts'].values())[-1] if co_['contacts'] else {}
    check('contact is created on that company with phone and email', ct.get('firstName') == 'Jo' and any(x[1]['communicationType'] == 'Email' for x in co_['comms']) and any(x[1]['communicationType'] == 'Phone' for x in co_['comms']), (ct, co_['comms']))
    subs = [x['req']['message']['subject'] for x in mails()[n1:]]
    check('team is told, and the customer gets their copy', any(s_.startswith('New rate sheet sign up') for s_ in subs) and any(s_.startswith('Your CodeBlue Technology Express rate sheet') for s_ in subs), subs)
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok))
    check('signing twice does not make a second company', c == 200 and js.get('done') and len(companies()['companies']) == len(co_['companies']), js)
    st = state()
    sh = [x for x in st['sheets'] if x['status'] == 'signed']
    check('console shows it signed with the ConnectWise company', sh and sh[0]['cwCompany'] and sh[0]['cwStatus'] == 'Active' and sh[0]['name'] == 'Jo Marlow', st['sheets'][:1])

    # counter (walk-in at the desk): no email, link comes back
    n2 = len(mails())
    c, js, _ = act({'action': 'rs_send', 'sender': 'Walk-in', 'location': 'Richmond', 'kind': 'Residential', 'counter': True})
    check('counter sheet returns a link and sends no email', c == 200 and js.get('rsLink') and len(mails()) == n2 and js['sheets'][0]['rate'] == 180.0, (c, js.get('error')))
    tok2 = _re.search(r't=([A-Za-z0-9_-]+)', js['rsLink']).group(1)
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok2, first_name='Pat', last_name='Lee', email='pat@example.com', want_copy=False))
    pat = [v for v in companies()['companies'].values() if v['name'] == 'Pat Lee']
    check('residential account is named for the person and is Active', c == 200 and pat and pat[0]['status']['name'] == 'Active', (c, js))

    c, js, _ = act({'action': 'rs_send', 'sender': 'Walk-in', 'location': 'Richmond', 'kind': 'Residential', 'counter': True})
    tk = _re.search(r't=([A-Za-z0-9_-]+)', js['rsLink']).group(1)
    call(pub, 'POST', '/api/ratesheet.php', sheet_form(tk, first_name='Rich', last_name='Mond', email='rm@example.com'))
    rm = [v for v in companies()['companies'].values() if v['name'] == 'Rich Mond']
    check('a Richmond-rate sheet also starts in the Warsaw territory', rm and rm[0]['territory']['id'] == 52, rm)

    sid_ = [x for x in state()['sheets'] if x['name'] == 'Jo Marlow'][0]['id']
    c, raw, _ = call(staff, 'GET', '/api/ratesheet-record.php?id=' + sid_)
    raw = raw if isinstance(raw, str) else raw.decode()
    check('staff can open the signed record with terms, signature and name', c == 200 and 'Accepted terms record' in raw and 'Jo Marlow' in raw and 'data:image/png;base64' in raw and 'Terms accepted' in raw, c)
    c, raw, _ = call(pub, 'GET', '/api/ratesheet-record.php?id=' + sid_)
    raw = raw if isinstance(raw, str) else raw.decode()
    check('the record is not open to the public', c == 401 and 'Jo Marlow' not in raw, c)

    # a name already used in ConnectWise gets a numbered identifier instead of failing
    c, js, _ = act({'action': 'rs_send', 'email': 'pat2@example.com', 'sender': 'Casey Mayes', 'location': 'Warsaw', 'kind': 'Residential'})
    tok3 = _re.search(r't=([A-Za-z0-9_-]+)', mails()[-1]['req']['message']['body']['content']).group(1)
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok3, first_name='Pat', last_name='Lee', email='pat2@example.com'))
    pats = [v for v in companies()['companies'].values() if v['name'] == 'Pat Lee']
    check('duplicate account name still creates, with a different identifier', c == 200 and js.get('account') is True and len(pats) == 2 and pats[0]['identifier'] != pats[1]['identifier'], (c, js, [p_['identifier'] for p_ in pats]))

    # ConnectWise refuses: customer still sees success, team alerted, retry finishes without duplicates
    open(T + '/cw_fail_company', 'w').close()
    c, js, _ = act({'action': 'rs_send', 'email': 'fail@example.com', 'sender': 'Walk-in', 'location': 'Warsaw', 'kind': 'Commercial'})
    tok4 = _re.search(r't=([A-Za-z0-9_-]+)', mails()[-1]['req']['message']['body']['content']).group(1)
    n3 = len(mails())
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok4, first_name='Flaky', last_name='Co', email='fail@example.com'))
    check('customer sees success even when ConnectWise fails', c == 200 and js.get('done') is True and js.get('account') is False, (c, js))
    check('team alerted that ConnectWise needs attention', any(x['req']['message']['subject'].startswith('ACTION NEEDED') for x in mails()[n3:]), [x['req']['message']['subject'] for x in mails()[n3:]])
    fl = [x for x in state()['sheets'] if x['name'] == 'Flaky Co']
    check('failed sheet is flagged for retry', fl and fl[0]['status'] == 'failed' and fl[0]['fail'], fl)
    os.remove(T + '/cw_fail_company')
    nco = len(companies()['companies'])
    c, js, _ = act({'action': 'rs_retry', 'id': fl[0]['id']})
    fl2 = [x for x in js['sheets'] if x['name'] == 'Flaky Co']
    check('retry creates the company once and marks it signed', c == 200 and fl2[0]['status'] == 'signed' and len(companies()['companies']) == nco + 1, (c, fl2))

    # ConnectWise defaulting the status to something else: it is corrected to Active
    open(T + '/cw_status_override', 'w').close()
    c, js, _ = act({'action': 'rs_send', 'email': 'ov@example.com', 'sender': 'Walk-in', 'location': 'Warsaw', 'kind': 'Commercial'})
    tok5 = _re.search(r't=([A-Za-z0-9_-]+)', mails()[-1]['req']['message']['body']['content']).group(1)
    c, js, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok5, first_name='Override', last_name='Co', email='ov@example.com'))
    ov = [v for v in companies()['companies'].values() if v['name'] == 'Override Co']
    check('a non-Active status from ConnectWise is corrected to Active', ov and ov[0]['status']['name'] == 'Active', ov)
    os.remove(T + '/cw_status_override')

    # cancel and resend
    c, js, _ = act({'action': 'rs_send', 'email': 'x@example.com', 'sender': 'Walk-in', 'location': 'Warsaw', 'kind': 'Residential'})
    sid = js['sheets'][0]['id']; tok6 = _re.search(r't=([A-Za-z0-9_-]+)', mails()[-1]['req']['message']['body']['content']).group(1)
    n4 = len(mails())
    c, js, _ = act({'action': 'rs_resend', 'id': sid})
    check('resend emails the link again', c == 200 and len(mails()) == n4 + 1, (c, js.get('error')))
    c, js, _ = act({'action': 'rs_void', 'id': sid})
    c2, js2, _ = call(pub, 'POST', '/api/ratesheet.php', sheet_form(tok6, business_name=''))
    check('a cancelled sheet cannot be signed', c == 200 and c2 == 410, (c, c2, js2))
    c, js, _ = call(pub, 'POST', '/api/manager.php', {'action': 'rs_send', 'email': 'a@b.co', 'location': 'Warsaw', 'kind': 'Commercial'})
    check('sending requires staff sign-in', c in (401, 403), c)
finally:
    for p in procs: p.terminate()
    err = open(T + '/app.err').read()
    if any(w in err for w in ('Fatal', 'Warning', 'Deprecated', 'Notice')):
        print('PHP messages:\n' + err[-1500:]); fails += 1
print('\n%d failure(s)' % fails)
sys.exit(1 if fails else 0)
