<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

// GET ?id=<photo id> -> the picture. Photos of items that are hidden from the website
// are only served to signed-in staff.
if ($_SERVER['REQUEST_METHOD'] !== 'GET') { te_fail(405, 'GET only.'); }
$db = te_db();
$s = $db->prepare('SELECT p.mime, p.data, i.listed FROM item_photos p JOIN items i ON i.id = p.item_id WHERE p.id=?');
$s->execute([(int) ($_GET['id'] ?? 0)]);
$r = $s->fetch();
if (!$r) { http_response_code(404); exit; }
$public = (int) $r['listed'] === 1;
if (!$public) {
    te_session();
    $u = $_SESSION['user'] ?? null;
    if (!is_array($u) || ($u['exp'] ?? 0) < time()) { http_response_code(404); exit; }
}
header('Content-Type: ' . $r['mime']);
header('X-Content-Type-Options: nosniff');
header('Cache-Control: ' . ($public ? 'public, max-age=31536000, immutable' : 'private, no-store'));
echo $r['data'];
