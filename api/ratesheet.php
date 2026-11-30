<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/graph.php';
require __DIR__ . '/lib/connectwise.php';
require __DIR__ . '/lib/ratesheet.php';

/*
 * Public side of the rate sheet (the customer's page, /rate-sheet/?t=<token>).
 *   GET  ?t=TOKEN          -> what the page shows (rate, location, terms, whether it is still open)
 *   POST {t, ...fields}    -> sign and submit; creates the ConnectWise company (Active) and contact
 * Sending a rate sheet is done by staff in the Schedule Manager (api/manager.php), not here.
 */

function te_rs_visitor(): string
{
    $v = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? '';
    if (!filter_var($v, FILTER_VALIDATE_IP)) { $v = $_SERVER['REMOTE_ADDR'] ?? ''; }
    return hash('sha256', $v . '|te-rs');
}

$token = (string) ($_GET['t'] ?? '');
$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'POST') { te_same_origin(); $in = te_body(400000); $token = (string) ($in['t'] ?? $token); }
elseif ($method !== 'GET') { te_fail(405, 'GET or POST only.'); }
if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/', $token)) { te_fail(404, 'This link is not valid.'); }
$db = te_db();
$r = te_rs_row($db, $token);
if (!$r) { te_fail(404, 'This link is not valid. Please ask us to send a new one.'); }

$done = in_array($r['status'], ['signed', 'failed'], true);   // 'failed' = signed, ConnectWise still to finish (staff retry)

if ($method === 'GET') {
    te_json(['ok' => true, 'location' => $r['location'], 'label' => te_rs_label($r['location']), 'kind' => $r['kind'], 'rate' => (float) $r['rate'],
             'email' => $r['email'], 'done' => $done, 'void' => $r['status'] === 'void',
             'legal' => te_rs_legal(), 'checkbox' => te_rs_checkbox()]);
}

if ($done) { te_json(['ok' => true, 'done' => true]); }
if ($r['status'] === 'void') { te_fail(410, 'This rate sheet was cancelled. Please contact us.'); }

$ip = te_rs_visitor();
$db->prepare('DELETE FROM ratelimit_rs WHERE at < ?')->execute([time() - 3600]);
$c = $db->prepare('SELECT COUNT(*) FROM ratelimit_rs WHERE ip=?'); $c->execute([$ip]);
if ((int) $c->fetchColumn() >= (int) te_cfg('rs_limit_per_visitor', 8)
    || (int) $db->query('SELECT COUNT(*) FROM ratelimit_rs')->fetchColumn() >= (int) te_cfg('rs_limit_total', 80)) {
    te_fail(429, 'Too many attempts. Please call us at (804) 456-4500.');
}
$db->prepare('INSERT INTO ratelimit_rs (ip, at) VALUES (?, ?)')->execute([$ip, time()]);

$first = te_clean((string) ($in['first_name'] ?? ''), 60);
$last  = te_clean((string) ($in['last_name'] ?? ''), 60);
$biz   = te_clean((string) ($in['business_name'] ?? ''), 100);
$email = strtolower(te_clean((string) ($in['email'] ?? ''), 120));
$phone = te_clean((string) ($in['phone'] ?? ''), 40);
$a1 = te_clean((string) ($in['addr1'] ?? ''), 100); $a2 = te_clean((string) ($in['addr2'] ?? ''), 100);
$city = te_clean((string) ($in['city'] ?? ''), 60); $state = te_clean((string) ($in['state'] ?? ''), 30); $zip = te_clean((string) ($in['zip'] ?? ''), 12);
$sig = (string) ($in['signature'] ?? '');
if ($first === '' || $last === '' || $a1 === '' || $city === '' || $state === '' || $zip === '') { te_fail(400, 'Please fill in every required field.'); }
if ($r['kind'] === 'Commercial' && $biz === '') { te_fail(400, 'Please enter your business name.'); }
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { te_fail(400, 'Please enter a valid email address.'); }
if (strlen(preg_replace('/\D/', '', $phone)) < 10) { te_fail(400, 'Please enter a phone number with area code.'); }
if (empty($in['agree'])) { te_fail(400, 'Please accept the terms to continue.'); }
if (!preg_match('#^data:image/png;base64,[A-Za-z0-9+/=]{200,}$#', $sig) || strlen($sig) > 300000) { te_fail(400, 'Please sign in the signature box.'); }

// Claim the sheet so a double click cannot make two accounts.
$db->exec('BEGIN IMMEDIATE');
$cur = te_rs_row($db, $token);
if (!$cur || in_array($cur['status'], ['signed', 'failed', 'void'], true)) { $db->exec('ROLLBACK'); te_json(['ok' => true, 'done' => true]); }
$db->prepare("UPDATE ratesheets SET status='signing', first_name=?, last_name=?, business_name=?, cust_email=?, phone=?, addr1=?, addr2=?, city=?, state=?, zip=?, want_copy=?, invoices_emailed=?, signature=?, signed_at=?, submitted_at=?, ip=? WHERE id=?")
   ->execute([$first, $last, $r['kind'] === 'Commercial' ? $biz : '', $email, $phone, $a1, $a2, $city, $state, $zip, empty($in['want_copy']) ? 0 : 1,
              empty($in['invoices_emailed']) ? 0 : 1, $sig, time(), time(), $ip, (int) $r['id']]);
$db->exec('COMMIT');

// The customer has signed. ConnectWise trouble is ours to fix; they always see success.
$ok = te_rs_finish($db, (int) $r['id']);
te_json(['ok' => true, 'done' => true, 'account' => $ok]);
