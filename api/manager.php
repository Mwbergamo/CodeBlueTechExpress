<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/graph.php';
require __DIR__ . '/lib/connectwise.php';
require __DIR__ . '/lib/roster.php';
require_once __DIR__ . '/lib/ratesheet.php';

/*
 * Staff API for the Schedule Manager (Microsoft 365 sign-in required).
 *   GET  ?action=state  -> everything the console shows, plus a CSRF token
 *   POST {action:...}   -> confirm | reschedule | deny | finish | capacity | defaultcap | signout
 *                          rs_send | rs_resend | rs_retry | rs_void (rate sheets)
 *                          saveitem | removeitem | addphoto | delphoto | mainphoto | pickup | release (inventory and pickup holds)
 * Customer emails are written by the technician in the console, but the
 * recipient is ALWAYS the address on the request, never taken from the browser.
 */

function te_state(PDO $db, array $user, ?string $warning = null): array
{
    $since = (new DateTimeImmutable('today'))->modify('-30 days')->format('Y-m-d');
    $s = $db->prepare("SELECT * FROM appointments WHERE day >= ? AND status <> 'removed' ORDER BY day, hour, id");
    $s->execute([$since]);
    $appts = []; $ids = [];
    foreach ($s as $r) {
        $a = [
            'id' => 'R' . $r['id'], 'day' => $r['day'], 'hour' => (int) $r['hour'],
            'name' => $r['name'], 'phone' => $r['phone'], 'email' => $r['email'],
            'address' => $r['address'], 'reason' => $r['reason'], 'status' => $r['status'],
            'created' => (int) $r['created'], 'thread' => [],
        ];
        if (te_cw_enabled()) {
            $a['sr'] = $r['cw_ticket'] !== null ? (int) $r['cw_ticket'] : null;
            $a['cwCompany'] = $r['cw_company'] !== null ? (int) $r['cw_company'] : null;
            if (in_array($r['status'], ['pending', 'asked'], true)) {
                $a['acct'] = te_appt_acct($db, $r);
                $a['ticketText'] = te_cw_ticket_text($r);
                $a['ticketSummary'] = te_cw_summary($r);
            }
        }
        if ($r['tech_id'] !== null) { $a['tech'] = ['id' => (int) $r['tech_id'], 'name' => (string) $r['tech_name'], 'onCalendar' => $r['sched_entry'] !== null]; }
        if ($r['ended_at'] !== null) { $a['endedAt'] = (int) $r['ended_at']; }
        if ($r['moved_day'] !== null) { $a['movedFrom'] = ['day' => $r['moved_day'], 'hour' => (int) $r['moved_hour']]; }
        $appts[(int) $r['id']] = $a; $ids[] = (int) $r['id'];
    }
    if ($ids) {
        $m = $db->query('SELECT appt_id, sender, at, text FROM messages WHERE appt_id IN (' . implode(',', $ids) . ') ORDER BY id');
        foreach ($m as $r) { $appts[(int) $r['appt_id']]['thread'][] = ['from' => $r['sender'], 'at' => (int) $r['at'], 'text' => $r['text']]; }
    }
    $cap = [];
    foreach ($db->query('SELECT day, cap FROM capacity') as $r) { $cap[$r['day']] = (int) $r['cap']; }
    $out = [];
    foreach ($db->query("SELECT * FROM outbox WHERE status='sent' ORDER BY id DESC LIMIT 200") as $r) {
        $out[] = ['id' => 'M' . $r['id'], 'kind' => $r['kind'], 'to' => $r['to_addr'], 'name' => $r['name'],
                  'subject' => $r['subject'], 'body' => $r['body'], 'at' => (int) $r['at']];
    }
    $inv = [];
    foreach ($db->query('SELECT * FROM items ORDER BY id DESC') as $r) {
        $iid = (int) $r['id'];
        $inv[] = ['id' => 'I' . $iid, 'mfg' => $r['mfg'], 'name' => $r['name'], 'category' => $r['category'],
                  'description' => $r['description'], 'price' => $r['price_cents'] / 100, 'qty' => (int) $r['qty'],
                  'listed' => (bool) $r['listed'], 'images' => te_item_photos($db, $iid)];
    }
    $holds = [];
    $hs = $db->prepare("SELECT * FROM holds WHERE status='active' OR created > ? ORDER BY id DESC LIMIT 300");
    $hs->execute([te_now_ms() - 90 * 86400000]);
    foreach ($hs as $r) {
        $holds[] = ['id' => 'H' . $r['id'], 'itemId' => 'I' . $r['item_id'], 'itemName' => $r['item_name'], 'itemMfg' => $r['item_mfg'],
                    'qty' => (int) $r['qty'], 'firstName' => $r['first_name'], 'lastName' => $r['last_name'], 'email' => $r['email'],
                    'phone' => $r['phone'], 'address' => $r['address'], 'status' => $r['status'],
                    'created' => (int) $r['created'], 'expires' => (int) $r['expires']];
    }
    $sheets = [];
    foreach ($db->query('SELECT * FROM ratesheets ORDER BY id DESC LIMIT 300') as $r) {
        $sheets[] = ['id' => 'S' . $r['id'], 'email' => $r['cust_email'] ?: $r['email'], 'sender' => $r['sender'], 'sentBy' => $r['sent_by'], 'location' => $r['location'], 'kind' => $r['kind'],
                     'rate' => (float) $r['rate'], 'status' => $r['status'], 'fail' => $r['fail_reason'], 'name' => trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? '')),
                     'business' => $r['business_name'], 'phone' => $r['phone'], 'cwCompany' => $r['cw_company'] !== null ? (int) $r['cw_company'] : null, 'cwStatus' => $r['cw_status'],
                     'link' => in_array($r['status'], ['sent', 'signing'], true) ? te_rs_link($r['token']) : null, 'sent' => (int) $r['sent_at'], 'signed' => $r['signed_at'] !== null ? (int) $r['signed_at'] * 1000 : null];
    }
    $tech = te_cw_enabled() ? te_roster($db) : [];
    $hourCap = $tech ? te_hour_caps($db) : [];
    te_session();
    return ['ok' => true, 'inv' => $inv, 'holds' => $holds, 'me' => ['name' => $user['name'], 'email' => $user['email']], 'csrf' => $_SESSION['csrf'] ?? '',
            'appts' => array_values($appts), 'capacity' => (object) $cap, 'defaultCap' => te_default_cap($db), 'outbox' => $out,
            'techs' => array_map(fn($id, $n) => ['id' => $id, 'name' => $n], array_keys($tech), array_values($tech)),
            'techMode' => $tech && $hourCap, 'hourCap' => (object) $hourCap, 'techWarning' => te_setting($db, 'cw_busy_err') ?: null,
            'sheets' => $sheets, 'rsReps' => te_rs_reps(), 'rsRates' => ['Warsaw' => te_rs_rate('Warsaw'), 'Richmond' => te_rs_rate('Richmond')], 'cwOn' => te_cw_enabled(), 'cwWarning' => te_setting($db, 'cw_warning') ?: null, 'warning' => $warning];
}

function te_appt(PDO $db, $id): array
{
    $n = (int) ltrim((string) $id, 'R');
    $s = $db->prepare('SELECT * FROM appointments WHERE id=?');
    $s->execute([$n]);
    $r = $s->fetch();
    if (!$r) { te_fail(404, 'That request no longer exists.'); }
    return $r;
}

/** Sends the email first; only a delivered email lets the change go through. */
function te_mail_or_fail(PDO $db, array $a, string $kind, array $in, array $user): int
{
    $subject = te_clean((string) ($in['subject'] ?? ''), 200);
    $body = trim((string) ($in['body'] ?? ''));
    if ($subject === '' || $body === '') { te_fail(400, 'Subject and message cannot be empty.'); }
    if (strlen($body) > 20000) { te_fail(400, 'Message is too long.'); }
    $err = null;
    try { te_send_mail($a['email'], $a['name'], $subject, $body); } catch (Throwable $e) { $err = $e->getMessage(); }
    $db->prepare('INSERT INTO outbox (appt_id,kind,to_addr,name,subject,body,at,status,error,sent_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
       ->execute([$a['id'], $kind, $a['email'], $a['name'], $subject, $body, te_now_ms(), $err === null ? 'sent' : 'failed', $err, $user['email']]);
    if ($err !== null) { error_log('te mail: ' . $err); te_fail(502, 'The email could not be sent, so nothing was changed. ' . $err); }
    return (int) $db->lastInsertId();
}

/** The dispatch calendar entry for a visit: [member, start, end] in UTC. A visit that ended early ends then. */
function te_entry_for(array $row, int $minutes = 60): array
{
    [$s] = te_block_ts($row['day'], (int) $row['hour']);
    return ['member' => (int) $row['tech_id'], 'start' => te_utc($s), 'end' => te_utc($s + 60 * max(15, min(60, $minutes)))];
}

/** Writes what the technician just did onto the ConnectWise ticket (status, notes, new time). */
function te_cw_after(PDO $db, array $before, string $act, array $ctx, array $user): ?string
{
    if (!te_cw_enabled()) { return null; }
    $row = te_appt($db, $before['id']);
    if (empty($row['cw_ticket'])) { return null; }
    $c = te_cw_cfg();
    $who = $user['name'] !== '' ? $user['name'] : $user['email'];
    $job = ['notes' => []];
    if ($act === 'confirm') {
        $job['status'] = (string) ($c['status_scheduled'] ?? 'Scheduled');
        if (!empty($row['tech_id'])) { $job['entry'] = te_entry_for($row); }
        $job['notes'][] = ($row['tech_name'] ? 'Assigned to ' . $row['tech_name'] . '. ' : '') . 'Approved by ' . $who . ' in the Schedule Manager for ' . te_when($row['day'], (int) $row['hour']) . '. Confirmation emailed to the customer.';
    } elseif ($act === 'deny') {
        if (!empty($c['status_denied'])) { $job['status'] = (string) $c['status_denied']; }
        $job['notes'][] = 'Declined by ' . $who . ' in the Schedule Manager. Customer emailed.';
    } elseif ($act === 'reschedule') {
        $job['summary'] = te_cw_summary($row);
        $job['required'] = te_cw_required($row);
        if (!empty($row['tech_id'])) { if (empty($row['sched_entry'])) { $job['entry'] = te_entry_for($row); } else { $job['move'] = te_entry_for($row); } }
        $job['notes'][] = 'Moved by ' . $who . ' from ' . te_when($before['day'], (int) $before['hour']) . ' to ' . te_when($row['day'], (int) $row['hour']) . '. Customer emailed.';
    } elseif ($act === 'finish') {
        if (!empty($c['status_completed'])) { $job['status'] = (string) $c['status_completed']; }
        $at = (int) ($ctx['at'] ?? 60);
        if (!empty($row['tech_id'])) {
            $e = te_entry_for($row, $at);
            $e['done'] = true;
            if (empty($row['sched_entry'])) { $job['entry'] = $e; } else { $job['move'] = $e; }
        }
        $job['notes'][] = 'Visit ended by ' . $who . ($at < 60 ? ' about ' . $at . ' minutes in.' : ' after the full hour.');
    }
    return te_cw_push($db, (int) $row['id'], (int) $row['cw_ticket'], $job);
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    $user = te_require_staff(false);
    if (($_GET['action'] ?? 'state') !== 'state') { te_fail(400, 'Unknown action.'); }
    $db = te_db();
    te_cw_sync($db);
    te_json(te_state($db, $user));
}
if ($method !== 'POST') { te_fail(405, 'GET or POST only.'); }

$user = te_require_staff(true);
$in = te_body(900000);   // photos arrive as data URLs; everything else is tiny
$act = (string) ($in['action'] ?? '');
$db = te_db();

if ($act === 'signout') {
    te_session();
    $_SESSION = [];
    session_destroy();
    te_json(['ok' => true]);
}

if ($act === 'capacity') {
    $days = $in['days'] ?? [];
    $cap = (int) ($in['cap'] ?? -1);
    if (!is_array($days) || !$days || count($days) > 31 || $cap < 0 || $cap > TE_MAX_CAP) { te_fail(400, 'Bad capacity.'); }
    $db->exec('BEGIN');
    $st = $db->prepare('INSERT INTO capacity (day, cap) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET cap=excluded.cap');
    foreach ($days as $d) {
        if (!is_string($d) || !te_valid_day($d)) { $db->exec('ROLLBACK'); te_fail(400, 'Bad date.'); }
        $st->execute([$d, $cap]);
    }
    $db->exec('COMMIT');
    te_json(te_state($db, $user));
}
if ($act === 'defaultcap') {
    $cap = (int) ($in['cap'] ?? -1);
    if ($cap < 0 || $cap > TE_MAX_CAP) { te_fail(400, 'Bad capacity.'); }
    $db->prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')->execute(['default_cap', (string) $cap]);
    te_json(te_state($db, $user));
}


if ($act === 'openday') {
    $days = $in['days'] ?? [];
    if (!is_array($days) || !$days || count($days) > 31) { te_fail(400, 'Bad dates.'); }
    $del = $db->prepare('DELETE FROM capacity WHERE day=?');
    foreach ($days as $d) { if (!is_string($d) || !te_valid_day($d)) { te_fail(400, 'Bad date.'); } $del->execute([$d]); }
    te_json(te_state($db, $user));
}

/* ---- technicians on Express (ConnectWise members) ---- */
if ($act === 'members') {
    if (!te_cw_enabled()) { te_fail(409, 'ConnectWise is not connected yet.'); }
    try { $list = te_cw_members(); } catch (Throwable $e) { te_fail(502, 'ConnectWise members could not be loaded. ' . $e->getMessage()); }
    $out = te_state($db, $user); $out['members'] = $list;
    te_json($out);
}
if ($act === 'savetechs') {
    if (!te_cw_enabled()) { te_fail(409, 'ConnectWise is not connected yet.'); }
    $want = $in['ids'] ?? [];
    if (!is_array($want) || count($want) > 40) { te_fail(400, 'Pick up to 40 technicians.'); }
    $want = array_values(array_unique(array_map('intval', $want)));
    try { $all = te_cw_members(); } catch (Throwable $e) { te_fail(502, 'ConnectWise members could not be loaded, so nothing was changed. ' . $e->getMessage()); }
    $byId = [];
    foreach ($all as $m) { $byId[$m['id']] = $m['name']; }
    foreach ($want as $id) { if (!isset($byId[$id])) { te_fail(400, 'One of those people is not an active ConnectWise member.'); } }
    $db->exec('BEGIN IMMEDIATE');
    $db->exec('DELETE FROM techs');
    $ins = $db->prepare('INSERT INTO techs (member_id, name, added) VALUES (?,?,?)');
    foreach ($want as $id) { $ins->execute([$id, $byId[$id], te_now_ms()]); }
    $db->exec('COMMIT');
    te_roster_invalidate($db);
    te_json(te_state($db, $user));
}
if ($act === 'freetechs') {
    $day = (string) ($in['day'] ?? ''); $hr = (int) ($in['hour'] ?? -1);
    if (!te_valid_day($day) || !in_array($hr, TE_HOURS, true)) { te_fail(400, 'Bad time.'); }
    $exceptId = !empty($in['id']) ? (int) ltrim((string) $in['id'], 'R') : null;
    $free = te_roster_on($db) ? te_free_techs($db, $day, $hr, $exceptId, true) : null;
    $out = te_state($db, $user);
    $out['free'] = $free === null ? null : array_map(fn($id, $n) => ['id' => $id, 'name' => $n], array_keys($free), array_values($free));
    te_json($out);
}

function te_item(PDO $db, $id): array
{
    $s = $db->prepare('SELECT * FROM items WHERE id=?');
    $s->execute([(int) ltrim((string) $id, 'I')]);
    $r = $s->fetch();
    if (!$r) { te_fail(404, 'That item no longer exists.'); }
    return $r;
}

if ($act === 'rs_send') {
    $email = strtolower(te_clean((string) ($in['email'] ?? ''), 120));
    $counter = !empty($in['counter']);                       // customer fills the form on this device; nothing is emailed
    $loc = (string) ($in['location'] ?? ''); $kind = (string) ($in['kind'] ?? '');
    $sender = te_clean((string) ($in['sender'] ?? ''), 60);
    if (!in_array($loc, TE_RS_LOCATIONS, true) || !in_array($kind, TE_RS_KINDS, true)) { te_fail(400, 'Pick a location and an account type.'); }
    if ($sender === '' || !in_array($sender, te_rs_reps(), true)) { $sender = TE_RS_WALKIN; }
    if (!$counter && !filter_var($email, FILTER_VALIDATE_EMAIL)) { te_fail(400, 'Enter the customer\'s email address.'); }
    $token = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    $rate = te_rs_rate($loc);
    $db->prepare('INSERT INTO ratesheets (token,email,sender,sent_by,location,kind,rate,status,sent_at) VALUES (?,?,?,?,?,?,?,?,?)')
       ->execute([$token, $counter ? '' : $email, $sender, $user['email'], $loc, $kind, $rate, 'sent', time()]);
    $link = te_rs_link($token);
    $warn = null;
    if (!$counter) {
        try { te_send_mail($email, '', 'Your CodeBlue Technology Express rate sheet', te_rs_email_html($loc, $rate, $link), true); }
        catch (Throwable $e) {
            error_log('te rs mail: ' . $e->getMessage());
            $db->prepare("UPDATE ratesheets SET status='void', fail_reason=? WHERE token=?")->execute(['Email not delivered: ' . substr($e->getMessage(), 0, 200), $token]);
            te_fail(502, 'The email could not be sent, so no rate sheet was created. ' . $e->getMessage());
        }
    }
    $st = te_state($db, $user);
    $st['rsLink'] = $link;
    te_json($st);
}

if (in_array($act, ['rs_resend', 'rs_retry', 'rs_void'], true)) {
    $q = $db->prepare('SELECT * FROM ratesheets WHERE id=?'); $q->execute([(int) ltrim((string) ($in['id'] ?? ''), 'S')]);
    $sh = $q->fetch();
    if (!$sh) { te_fail(404, 'That rate sheet no longer exists.'); }
    if ($act === 'rs_resend') {
        if ($sh['status'] !== 'sent') { te_fail(409, 'That rate sheet is no longer waiting for the customer.'); }
        $to = strtolower(te_clean((string) ($in['email'] ?? $sh['email']), 120));
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) { te_fail(400, 'Enter the customer\'s email address.'); }
        try { te_send_mail($to, '', 'Your CodeBlue Technology Express rate sheet', te_rs_email_html($sh['location'], (float) $sh['rate'], te_rs_link($sh['token'])), true); }
        catch (Throwable $e) { error_log('te rs mail: ' . $e->getMessage()); te_fail(502, 'The email could not be sent. ' . $e->getMessage()); }
        $db->prepare('UPDATE ratesheets SET email=?, resent_at=? WHERE id=?')->execute([$to, time(), (int) $sh['id']]);
    } elseif ($act === 'rs_retry') {
        if ($sh['status'] !== 'failed') { te_fail(409, 'That rate sheet does not need a retry.'); }
        if (!te_rs_finish($db, (int) $sh['id'])) {
            $q->execute([(int) $sh['id']]); $now = $q->fetch();
            te_json(te_state($db, $user, 'ConnectWise still could not finish this one: ' . $now['fail_reason']));
        }
    } else {
        if ($sh['status'] !== 'sent') { te_fail(409, 'Only a rate sheet still waiting for the customer can be cancelled.'); }
        $db->prepare("UPDATE ratesheets SET status='void' WHERE id=?")->execute([(int) $sh['id']]);
    }
    te_json(te_state($db, $user));
}

if ($act === 'saveitem') {
    $name = te_clean((string) ($in['name'] ?? ''), 150);
    $mfg  = te_clean((string) ($in['mfg'] ?? ''), 80);
    $cat  = te_clean((string) ($in['category'] ?? 'Other'), 40) ?: 'Other';
    $desc = te_clean((string) ($in['description'] ?? ''), 2000);
    $price = $in['price'] ?? null; $qty = $in['qty'] ?? null;
    if ($name === '' || $mfg === '') { te_fail(400, 'Please enter the item name and the MFG part number.'); }
    if (!is_numeric($price) || (float) $price < 0 || (float) $price > 1000000) { te_fail(400, 'Please enter a price.'); }
    if (!is_numeric($qty) || (float) $qty != floor((float) $qty) || (float) $qty < 0 || (float) $qty > 100000) { te_fail(400, 'Quantity must be a whole number, zero or more.'); }
    $cents = (int) round(((float) $price) * 100); $qty = (int) $qty; $listed = empty($in['listed']) ? 0 : 1;
    $now = te_now_ms();
    if (!empty($in['id'])) {
        $it = te_item($db, $in['id']);
        $db->exec('BEGIN IMMEDIATE');
        if ($qty < te_held($db, (int) $it['id'])) { $db->exec('ROLLBACK'); te_fail(409, 'Quantity cannot be lower than the ' . te_held($db, (int) $it['id']) . ' currently on hold.'); }
        $db->prepare('UPDATE items SET name=?, mfg=?, category=?, description=?, price_cents=?, qty=?, listed=?, updated=? WHERE id=?')
           ->execute([$name, $mfg, $cat, $desc, $cents, $qty, $listed, $now, $it['id']]);
        $db->exec('COMMIT');
        $savedId = 'I' . $it['id'];
    } else {
        $db->prepare('INSERT INTO items (mfg,name,category,description,price_cents,qty,listed,created,updated) VALUES (?,?,?,?,?,?,?,?,?)')
           ->execute([$mfg, $name, $cat, $desc, $cents, $qty, $listed, $now, $now]);
        $savedId = 'I' . $db->lastInsertId();
    }
    $out = te_state($db, $user); $out['savedId'] = $savedId;
    te_json($out);
}
if ($act === 'removeitem') {
    $it = te_item($db, $in['id'] ?? '');
    if (te_held($db, (int) $it['id']) > 0) { te_fail(409, 'This item has active holds. Release or finish them first.'); }
    $db->prepare('DELETE FROM items WHERE id=?')->execute([$it['id']]);
    te_json(te_state($db, $user));
}
if ($act === 'addphoto') {
    $it = te_item($db, $in['itemId'] ?? '');
    [$mime, $bytes] = te_decode_photo((string) ($in['data'] ?? ''));
    $db->exec('BEGIN IMMEDIATE');
    $n = $db->prepare('SELECT COUNT(*), COALESCE(MAX(pos), 0) FROM item_photos WHERE item_id=?');
    $n->execute([$it['id']]);
    [$count, $maxpos] = array_values($n->fetch());
    if ((int) $count >= TE_MAX_PHOTOS) { $db->exec('ROLLBACK'); te_fail(409, 'An item can have up to ' . TE_MAX_PHOTOS . ' photos.'); }
    $ins = $db->prepare('INSERT INTO item_photos (item_id, pos, mime, data, created) VALUES (?,?,?,?,?)');
    $ins->bindValue(1, $it['id']); $ins->bindValue(2, (int) $maxpos + 1); $ins->bindValue(3, $mime);
    $ins->bindValue(4, $bytes, PDO::PARAM_LOB); $ins->bindValue(5, te_now_ms());
    $ins->execute();
    $db->exec('COMMIT');
    te_json(te_state($db, $user));
}
if ($act === 'delphoto' || $act === 'mainphoto') {
    $s = $db->prepare('SELECT item_id FROM item_photos WHERE id=?');
    $s->execute([(int) ($in['id'] ?? 0)]);
    $iid = $s->fetchColumn();
    if ($iid === false) { te_fail(404, 'That photo no longer exists.'); }
    $pid = (int) $in['id'];
    if ($act === 'delphoto') {
        $db->prepare('DELETE FROM item_photos WHERE id=?')->execute([$pid]);
    } else {
        $ids = $db->prepare('SELECT id FROM item_photos WHERE item_id=? AND id<>? ORDER BY pos, id');
        $ids->execute([$iid, $pid]);
        $order = array_merge([$pid], array_map('intval', array_column($ids->fetchAll(), 'id')));
        $up = $db->prepare('UPDATE item_photos SET pos=? WHERE id=?');
        foreach ($order as $i => $id2) { $up->execute([$i + 1, $id2]); }
    }
    te_json(te_state($db, $user));
}

function te_hold_row(PDO $db, $id): array
{
    $s = $db->prepare('SELECT * FROM holds WHERE id=?');
    $s->execute([(int) ltrim((string) $id, 'H')]);
    $r = $s->fetch();
    if (!$r) { te_fail(404, 'That hold no longer exists.'); }
    return $r;
}
if ($act === 'pickup') {
    $h = te_hold_row($db, $in['id'] ?? '');
    $db->exec('BEGIN IMMEDIATE');
    $cur = $db->prepare('SELECT status, expires FROM holds WHERE id=?'); $cur->execute([$h['id']]); $c = $cur->fetch();
    if ($c['status'] !== 'active' || (int) $c['expires'] < te_now_ms()) { $db->exec('ROLLBACK'); te_fail(409, 'That hold is no longer active.'); }
    $db->prepare("UPDATE holds SET status='completed', closed=? WHERE id=?")->execute([te_now_ms(), $h['id']]);
    $db->prepare('UPDATE items SET qty = MAX(0, qty - ?), updated=? WHERE id=?')->execute([$h['qty'], te_now_ms(), $h['item_id']]);
    $db->exec('COMMIT');
    te_json(te_state($db, $user));
}
if ($act === 'release') {
    $h = te_hold_row($db, $in['id'] ?? '');
    if ($h['status'] !== 'active' || (int) $h['expires'] < te_now_ms()) { te_fail(409, 'That hold is no longer active.'); }
    te_mail_or_fail($db, ['id' => null, 'email' => $h['email'], 'name' => $h['first_name'] . ' ' . $h['last_name']], 'release', $in, $user);
    $db->prepare("UPDATE holds SET status='released', closed=? WHERE id=? AND status='active'")->execute([te_now_ms(), $h['id']]);
    te_json(te_state($db, $user));
}

$a = te_appt($db, $in['id'] ?? '');
$id = (int) $a['id'];

if ($act === 'cw_company') {                              // step 1 of approving: the customer in ConnectWise
    if (!te_cw_enabled()) { te_fail(409, 'ConnectWise is not connected yet. ' . te_cw_why()); }
    if (!in_array($a['status'], ['pending', 'asked'], true)) { te_fail(409, 'That request was already handled.'); }
    $acct = is_array($in['acct'] ?? null) ? $in['acct'] : [];
    if (empty($a['cw_company'])) {
        try { te_appt_make_account($db, $a, $acct); }
        catch (Throwable $e) { error_log('te account: ' . $e->getMessage()); te_fail(502, 'ConnectWise could not create the customer. ' . $e->getMessage()); }
    }
    te_json(te_state($db, $user));
}
$open = in_array($a['status'], ['pending', 'asked'], true);

if ($act === 'finish') {
    $at = (int) ($in['at'] ?? -1);
    if ($a['status'] !== 'confirmed' || !in_array($at, [15, 30, 45, 60], true)) { te_fail(409, 'That visit cannot be ended.'); }
    $db->prepare("UPDATE appointments SET status='completed', ended_at=? WHERE id=?")->execute([$at, $id]);
    te_json(te_state($db, $user, te_cw_after($db, $a, 'finish', ['at' => $at], $user)));
}

if (!in_array($act, ['confirm', 'deny', 'reschedule'], true)) { te_fail(400, 'Unknown action.'); }

if ($act === 'confirm') {
    if (!$open) { te_fail(409, 'That request was already handled.'); }
    if (te_cw_enabled() && empty($a['cw_company'])) { te_fail(409, 'Create the customer in ConnectWise first (step 1 of the approval).'); }
    $techPick = null;
    if (te_roster_on($db) && ($free = te_free_techs($db, $a['day'], (int) $a['hour'], $id, true)) !== null) {
        $tid = (int) ($in['tech'] ?? 0);
        if (!$free) { te_fail(409, 'No technician is free at ' . te_when($a['day'], (int) $a['hour']) . ' in ConnectWise. Reschedule this request or deny it.'); }
        if (!isset($free[$tid])) { te_fail(409, 'Pick which technician takes this visit (only technicians free at that time can be chosen).'); }
        $techPick = [$tid, $free[$tid]];
    } elseif (te_confirmed($db, $a['day'], (int) $a['hour'], $id) >= te_cap_of($db, $a['day'])) { te_fail(409, 'All seats this hour are already confirmed.'); }
}
if ($act === 'deny' && !$open) { te_fail(409, 'That request was already handled.'); }
if ($act === 'reschedule') {
    if (!$open && $a['status'] !== 'confirmed') { te_fail(409, 'That visit cannot be moved.'); }
    $nd = (string) ($in['day'] ?? ''); $nh = (int) ($in['hour'] ?? -1);
    if (!te_slot_ok($nd, $nh) || ($nd === $a['day'] && $nh === (int) $a['hour'])) { te_fail(400, 'Pick a different, open time.'); }
    if (!te_slot_free($db, $nd, $nh, $id)) { te_fail(409, 'That hour has no open seat.'); }
    if ($a['status'] === 'confirmed' && $a['tech_id'] !== null && te_roster_on($db)) {
        $free = te_free_techs($db, $nd, $nh, $id, true);
        if ($free !== null && !isset($free[(int) $a['tech_id']])) { te_fail(409, $a['tech_name'] . ' is not free at ' . te_when($nd, $nh) . ' in ConnectWise. Pick another time.'); }
    }
}

if ($act === 'confirm' && te_cw_enabled() && empty($a['cw_ticket'])) {
    // Step 2: the service ticket, under the company created in step 1. Saved at once so a retry never makes a second one.
    try {
        $tk = te_cw_create_ticket($a, (int) $a['cw_company'], (int) $a['cw_contact'], (string) ($in['ticket_summary'] ?? ''), (string) ($in['ticket_text'] ?? ''));
    } catch (Throwable $e) {
        error_log('te ticket: ' . $e->getMessage());
        te_fail(502, 'The ConnectWise ticket could not be created, so nothing was changed. ' . $e->getMessage());
    }
    $db->prepare('UPDATE appointments SET cw_ticket=?, cw_error=NULL WHERE id=?')->execute([$tk, $id]);
    $a['cw_ticket'] = $tk;
}

$kind = $act;
te_mail_or_fail($db, $a, $kind, $in, $user);

$db->exec('BEGIN IMMEDIATE');
if ($act === 'confirm') {
    $db->prepare("UPDATE appointments SET status='confirmed', tech_id=?, tech_name=? WHERE id=?")->execute([$techPick[0] ?? null, $techPick[1] ?? null, $id]);
} elseif ($act === 'deny') {
    $db->prepare("UPDATE appointments SET status='denied' WHERE id=?")->execute([$id]);
} else {
    $db->prepare("UPDATE appointments SET moved_day=?, moved_hour=?, day=?, hour=?, status=CASE WHEN status='asked' THEN 'pending' ELSE status END WHERE id=?")
       ->execute([$a['day'], $a['hour'], $nd, $nh, $id]);
}
$db->exec('COMMIT');
te_json(te_state($db, $user, te_cw_after($db, $a, $act, [], $user)));
