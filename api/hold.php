<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/graph.php';

// Public: place a pickup hold. POST JSON { itemId, qty, firstName, lastName, email, phone, address }
// -> { ok: true, expires: ISO time, emailed: bool }. A hold lasts TE_HOLD_HOURS hours.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { te_fail(405, 'POST only.'); }
te_same_origin();
$in = te_body();
$db = te_db();

// Abuse limits (own counter, so hold traffic never blocks visit requests).
$visitor = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? '';
if (!filter_var($visitor, FILTER_VALIDATE_IP)) { $visitor = $_SERVER['REMOTE_ADDR'] ?? ''; }
$ip = hash('sha256', $visitor . '|te-hold');
$db->prepare('DELETE FROM ratelimit_hold WHERE at < ?')->execute([time() - 3600]);
$c = $db->prepare('SELECT COUNT(*) FROM ratelimit_hold WHERE ip=?');
$c->execute([$ip]);
$total = (int) $db->query('SELECT COUNT(*) FROM ratelimit_hold')->fetchColumn();
if ((int) $c->fetchColumn() >= (int) te_cfg('hold_limit_per_visitor', 5) || $total >= (int) te_cfg('hold_limit_total', 60)) {
    te_fail(429, 'Too many requests. Please call us at (804) 456-4500.');
}

$first   = te_clean((string) ($in['firstName'] ?? ''), 60);
$last    = te_clean((string) ($in['lastName'] ?? ''), 60);
$address = te_clean((string) ($in['address'] ?? ''), 200);
$phone   = te_clean((string) ($in['phone'] ?? ''), 40);
$email   = strtolower(te_clean((string) ($in['email'] ?? ''), 120));
$qty     = (int) ($in['qty'] ?? 1);
if ($first === '' || $last === '' || $address === '') { te_fail(400, 'Please fill in every field.'); }
if (strlen(preg_replace('/\D/', '', $phone)) < 10) { te_fail(400, 'Please enter a phone number with area code.'); }
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { te_fail(400, 'Please enter a valid email address.'); }
if ($qty < 1 || $qty > TE_MAX_HOLD_QTY) { te_fail(400, 'You can hold up to ' . TE_MAX_HOLD_QTY . ' of one item.'); }

$itemId = (int) ltrim((string) ($in['itemId'] ?? ''), 'I');
$db->exec('BEGIN IMMEDIATE');
try {
    $s = $db->prepare('SELECT * FROM items WHERE id=? AND listed=1');
    $s->execute([$itemId]);
    $it = $s->fetch();
    if (!$it) { $db->exec('ROLLBACK'); te_fail(404, 'That item is not available.'); }
    if ((int) $it['qty'] - te_held($db, $itemId) < $qty) { $db->exec('ROLLBACK'); te_fail(409, 'Sorry, someone just held the last one. Please call us at (804) 456-4500.'); }
    $mine = $db->prepare("SELECT COUNT(*) FROM holds WHERE email=? AND status='active' AND expires > ?");
    $mine->execute([$email, te_now_ms()]);
    if ((int) $mine->fetchColumn() >= TE_MAX_HOLDS_EMAIL) { $db->exec('ROLLBACK'); te_fail(409, 'You already have ' . TE_MAX_HOLDS_EMAIL . ' items on hold. Please pick those up first, or call us at (804) 456-4500.'); }
    $now = te_now_ms(); $expires = $now + TE_HOLD_HOURS * 3600 * 1000;
    $db->prepare('INSERT INTO holds (item_id,item_name,item_mfg,qty,first_name,last_name,email,phone,address,status,created,expires) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
       ->execute([$itemId, $it['name'], $it['mfg'], $qty, $first, $last, $email, $phone, $address, 'active', $now, $expires]);
    $db->prepare('INSERT INTO ratelimit_hold (ip, at) VALUES (?, ?)')->execute([$ip, time()]);
    $db->exec('COMMIT');
} catch (Throwable $e) {
    if ($db->inTransaction()) { $db->exec('ROLLBACK'); }
    error_log('te hold: ' . $e->getMessage());
    te_fail(500, 'We could not place that hold.');
}

// The hold is saved. Now email the customer, and tell the team.
$until = te_hold_when($expires);
$what = ($qty > 1 ? $qty . ' x ' : '') . $it['name'] . ' (part ' . $it['mfg'] . ')';
$emailed = true;
try {
    te_send_mail($email, $first . ' ' . $last, 'Your pickup hold at CodeBlue Tech Express',
        "Hi $first,\n\nWe are holding this for you:\n\n$what\n\nHeld until: $until\n\nPick it up at:\n5020 Richmond Rd. Suite B, Warsaw, VA 22572\nBring a photo ID. You pay when you pick it up.\n\n"
        . "If you will not be able to make it, call us at (804) 456-4500 and we will release it. After the hold ends the item goes back on the shelf.\n\n"
        . "CodeBlue Tech Express\nTechnology is what we do, people are why we do it.\n");
} catch (Throwable $e) { $emailed = false; error_log('te hold mail: ' . $e->getMessage()); }
$host = $_SERVER['HTTP_HOST'] ?? 'codebluetechexpress.com';
foreach ((array) te_cfg('notify_to', []) as $to) {
    if (!is_string($to) || $to === '') { continue; }
    try {
        te_send_mail($to, 'CodeBlue Tech Express', 'New pickup hold: ' . $it['name'] . ', ' . $first . ' ' . $last,
            "A customer placed a pickup hold on the website.\n\nItem: $what\nHeld until: $until\n\nName: $first $last\nPhone: $phone\nEmail: $email\nAddress: $address\n\nManage holds: https://$host/manage/\n");
    } catch (Throwable $e) { error_log('te hold notify: ' . $e->getMessage()); }
}
te_json(['ok' => true, 'expires' => gmdate('c', intdiv($expires, 1000)), 'emailed' => $emailed]);
