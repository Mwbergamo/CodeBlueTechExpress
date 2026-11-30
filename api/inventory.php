<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';

// GET -> JSON list of the items shown on the website. qty is what a customer can
// still hold right now (on hand minus active pickup holds).
if ($_SERVER['REQUEST_METHOD'] !== 'GET') { te_fail(405, 'GET only.'); }
$db = te_db();
$out = [];
foreach ($db->query('SELECT * FROM items WHERE listed=1 ORDER BY updated DESC, id DESC') as $r) {
    $id = (int) $r['id'];
    $out[] = [
        'id' => (string) $id, 'mfg' => $r['mfg'], 'name' => $r['name'], 'brand' => '', 'category' => $r['category'],
        'description' => $r['description'], 'price' => $r['price_cents'] / 100,
        'qty' => max(0, (int) $r['qty'] - te_held($db, $id)),
        'images' => array_column(te_item_photos($db, $id), 'url'),
    ];
}
te_json($out);
