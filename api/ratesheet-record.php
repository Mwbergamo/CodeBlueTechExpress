<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/graph.php';
require __DIR__ . '/lib/connectwise.php';
require_once __DIR__ . '/lib/ratesheet.php';

/*
 * Printable record of one rate sheet (what was sent, and when signed: terms, signature, time, address).
 * Staff only. Opens in its own tab from the Rate sheets list; Print > Save as PDF makes the file.
 *   GET ?id=S12
 */
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');

function te_rec_page(string $inner, int $code = 200): void
{
    http_response_code($code);
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Rate sheet record | CodeBlue Tech Express</title><style>'
        . 'body{margin:0;background:#E9EBEF;font-family:Arial,Helvetica,sans-serif;color:#1B2030}.bar{position:sticky;top:0;background:#00235d;color:#fff;padding:12px 20px;display:flex;justify-content:space-between;align-items:center;font-weight:700}'
        . '.bar button{background:#fff;color:#00235d;border:0;border-radius:999px;padding:9px 18px;font-weight:700;cursor:pointer;font-size:14px}'
        . '.sheet{width:8.5in;max-width:100%;box-sizing:border-box;min-height:11in;margin:24px auto;background:#fff;padding:.6in .65in;box-shadow:0 2px 12px rgba(0,0,0,.15)}'
        . '.lh{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #00235d;padding-bottom:10px;margin-bottom:16px}.lh img{height:44px}.lh .t{font-size:12px;color:#5A6472;text-align:right}'
        . '.badge{display:inline-block;font-size:10.5px;font-weight:700;text-transform:uppercase;padding:3px 9px;border-radius:999px;background:#E4F7EC;color:#1E6A3A}.badge.w{background:#FCF3D9;color:#8A6D1D}.badge.x{background:#FBE6E4;color:#A6362B}'
        . 'h3{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#5A6472;margin:18px 0 6px}.g{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;font-size:12.5px}.g .k{color:#5A6472}.g .v{font-weight:700}'
        . '.legal{font-size:10.5px;line-height:1.5;white-space:pre-wrap;border:1px solid #E2E5EA;border-radius:6px;padding:12px;background:#FAFBFC}.cb{display:flex;gap:8px;margin-top:10px;font-size:11px;line-height:1.5}.cb b{flex:none;width:14px;height:14px;border:1.5px solid #00235d;border-radius:3px;text-align:center;line-height:14px;font-size:11px;color:#00235d}'
        . '.sig{margin-top:18px;border-top:1px solid #E2E5EA;padding-top:12px;display:flex;justify-content:space-between;align-items:flex-end;gap:24px}.sig img{display:block;max-width:320px;max-height:90px;border-bottom:1px solid #1B2030;padding-bottom:4px}.sig .m{font-size:10.5px;color:#5A6472;text-align:right;line-height:1.6}'
        . '.err{max-width:640px;margin:24px auto;padding:14px 18px;background:#FBE6E4;border:1px solid #E5534B;color:#8a2a24;border-radius:10px}'
        . '@media print{body{background:#fff}.bar{display:none}.sheet{box-shadow:none;margin:0;width:auto;min-height:auto;padding:.4in .5in}@page{size:letter;margin:.4in}}'
        . '</style></head><body>' . $inner . '</body></html>';
    exit;
}

te_session();
$u = $_SESSION['user'] ?? null;
if (!is_array($u) || ($u['exp'] ?? 0) < time()) { te_rec_page('<div class="err">Please sign in to the Schedule Manager first, then open this record again.</div>', 401); }

$db = te_db();
$q = $db->prepare('SELECT * FROM ratesheets WHERE id=?');
$q->execute([(int) ltrim((string) ($_GET['id'] ?? ''), 'S')]);
$r = $q->fetch();
if (!$r) { te_rec_page('<div class="err">That rate sheet was not found.</div>', 404); }

$e = static fn ($v): string => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
$f = static fn (int $ts): string => (new DateTimeImmutable('@' . $ts))->setTimezone(new DateTimeZone('America/New_York'))->format('F j, Y \a\t g:i:s A T');
$signed = in_array($r['status'], ['signed', 'failed'], true);
$badge = $r['status'] === 'signed' ? '<span class="badge">Signed, in ConnectWise</span>' : ($r['status'] === 'failed' ? '<span class="badge x">Signed, ConnectWise needs a retry</span>'
       : ($r['status'] === 'void' ? '<span class="badge x">Cancelled</span>' : '<span class="badge w">Sent, not signed yet</span>'));
$row = static fn (string $k, string $v): string => '<div><span class="k">' . $k . ':</span> <span class="v">' . $v . '</span></div>';
$addr = trim((string) $r['addr1'] . ($r['addr2'] ? ', ' . $r['addr2'] : '') . ($r['city'] ? ', ' . $r['city'] : '') . ($r['state'] ? ', ' . $r['state'] : '') . ($r['zip'] ? ' ' . $r['zip'] : ''));

$h = '<div class="bar"><span>Rate sheet record</span><button onclick="window.print()">Print / Save as PDF</button></div><div class="sheet">'
   . '<div class="lh"><img src="/assets/img/logo-full.png" alt="CodeBlue Technology Express"><div class="t"><b>' . ($signed ? 'Accepted terms record' : 'Rate sheet') . '</b><br>' . $badge . '</div></div>'
   . '<h3>Rate sheet</h3><div class="g">'
   . $row('Rate', '$' . number_format((float) $r['rate'], 2) . ' per hour, ' . $e(te_rs_label($r['location'])))
   . $row('Account type', $e($r['kind'])) . $row('Sent by', $e($r['sender']) . ' (' . $e($r['sent_by']) . ')')
   . $row('Sent', $e($f((int) $r['sent_at']))) . ($r['email'] !== '' ? $row('Emailed to', $e($r['email'])) : $row('Delivery', 'Opened on the counter device'))
   . ($r['resent_at'] ? $row('Last resent', $e($f((int) $r['resent_at']))) : '') . '</div>';
if ($signed) {
    $name = trim($r['first_name'] . ' ' . $r['last_name']);
    $h .= '<h3>Customer</h3><div class="g">' . $row('Name', $e($name)) . $row('Email', $e($r['cust_email'])) . $row('Phone', $e($r['phone'])) . $row('Address', $e($addr))
        . $row('Copy of sign up emailed', $r['want_copy'] ? 'Yes' : 'No') . $row('Invoice copies emailed', $r['invoices_emailed'] ? 'Yes' : 'No')
        . $row('ConnectWise', $r['cw_company'] ? 'Company #' . (int) $r['cw_company'] . ', ' . $e($r['cw_status'] ?: 'Active') : '<span style="color:#A6362B">Not in ConnectWise yet</span>') . '</div>'
        . '<h3>Terms accepted</h3><div class="legal">' . $e(te_rs_legal()) . '</div><div class="cb"><b>&#10003;</b><span>' . $e(te_rs_checkbox()) . '</span></div>'
        . '<div class="sig"><div>' . (preg_match('#^data:image/png;base64,[A-Za-z0-9+/=]+$#', (string) $r['signature']) ? '<img src="' . $e($r['signature']) . '" alt="Customer signature">' : '') . '</div>'
        . '<div class="m"><b>Signed by ' . $e($name) . '</b><br>' . $e($f((int) $r['signed_at'])) . '<br>IP address (hashed): ' . $e(substr((string) $r['ip'], 0, 12)) . '</div></div>';
} else {
    $h .= '<p style="font-size:13px;color:#5A6472;margin-top:24px">The customer has not signed this rate sheet yet. The signed record appears here once they submit it.</p>';
}
te_rec_page($h . '</div>');
