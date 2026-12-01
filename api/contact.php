<?php
declare(strict_types=1);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/graph.php';

// Public contact form. POST JSON { firstName, lastName, business, phone, email, reason }.
// Emailed to contact_to in config.php (default express@codebluetechnology.com); Reply goes to the customer.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { te_fail(405, 'POST only.'); }
te_same_origin();
$in = te_body();
$db = te_db();

$visitor = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? '';
if (!filter_var($visitor, FILTER_VALIDATE_IP)) { $visitor = $_SERVER['REMOTE_ADDR'] ?? ''; }
$ip = hash('sha256', $visitor . '|te');
$db->prepare('DELETE FROM ratelimit_contact WHERE at < ?')->execute([time() - 3600]);
$c = $db->prepare('SELECT COUNT(*) FROM ratelimit_contact WHERE ip=?');
$c->execute([$ip]);
$total = (int) $db->query('SELECT COUNT(*) FROM ratelimit_contact')->fetchColumn();
if ((int) $c->fetchColumn() >= (int) te_cfg('contact_limit_per_visitor', 5) || $total >= (int) te_cfg('contact_limit_total', 60)) {
    te_fail(429, 'Too many messages. Please call us at (804) 456-4500.');
}

$first    = te_clean((string) ($in['firstName'] ?? ''), 60);
$last     = te_clean((string) ($in['lastName'] ?? ''), 60);
$business = te_clean((string) ($in['business'] ?? ''), 100);
$phone    = te_clean((string) ($in['phone'] ?? ''), 40);
$email    = strtolower(te_clean((string) ($in['email'] ?? ''), 120));
$reason   = te_clean((string) ($in['reason'] ?? ''), 4000);
if ($first === '' || $last === '' || $reason === '') { te_fail(400, 'Please fill in every field.'); }
if (strlen(preg_replace('/\D/', '', $phone)) < 10) { te_fail(400, 'Please enter a phone number with area code.'); }
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { te_fail(400, 'Please enter a valid email address.'); }

$to = (string) te_cfg('contact_to', 'express@codebluetechnology.com');
$name = $first . ' ' . $last;
$body = "New message from the CodeBlue Tech Express website.\n\n"
      . "Name: $name\n" . ($business !== '' ? "Business: $business\n" : '')
      . "Phone: $phone\nEmail: $email\n\nMessage:\n$reason\n\n(Reply to this email to answer them directly.)\n";
try {
    te_send_mail($to, 'CodeBlue Tech Express', 'Website message from ' . $name, $body, false, $email);
} catch (Throwable $e) {
    error_log('te contact: ' . $e->getMessage());
    te_fail(502, 'We could not send that message.');
}
$db->prepare('INSERT INTO ratelimit_contact (ip, at) VALUES (?, ?)')->execute([$ip, time()]);
te_json(['ok' => true]);
