<?php
declare(strict_types=1);
/*
 * Shared setup for every API endpoint: config, database, JSON helpers,
 * session, and the scheduling rules (hours, capacity, status flow).
 *
 * Private files (config.php, the SQLite database, cached tokens) live in a
 * "te-private" folder OUTSIDE the web root. It is found by walking up from this
 * file, or set explicitly with the TE_PRIVATE_DIR environment variable.
 */

date_default_timezone_set('America/New_York');

const TE_HOURS      = [11, 12, 13, 14, 15];   // one-hour visits, 11 AM to 4 PM
const TE_MAX_CAP    = 6;
const TE_DEFAULT_CAP = 2;
const TE_WEEKS_AHEAD = 8;
const TE_ACTIVE     = ['pending', 'asked', 'confirmed'];

const TE_HOLD_HOURS     = 48;                 // how long a pickup hold lasts
const TE_MAX_PHOTOS     = 5;                  // photos per inventory item
const TE_PHOTO_MAX      = 450000;             // bytes per photo after the browser shrinks it
const TE_MAX_HOLD_QTY   = 3;                  // most of one item a customer can hold at once
const TE_MAX_HOLDS_EMAIL = 2;                 // active holds per email address

function te_private_dir(): ?string
{
    $env = getenv('TE_PRIVATE_DIR');
    if ($env && is_dir($env)) { return rtrim($env, '/\\'); }
    $dir = __DIR__;
    for ($i = 0; $i < 6; $i++) {
        $dir = dirname($dir);
        if (is_dir($dir . '/te-private')) { return $dir . '/te-private'; }
    }
    return null;
}

function te_config(): array
{
    static $cfg = null;
    if ($cfg !== null) { return $cfg; }
    $dir = te_private_dir();
    if (!$dir || !is_file($dir . '/config.php')) {
        te_fail(503, 'The scheduling service is not set up yet.');
    }
    $cfg = require $dir . '/config.php';
    if (!is_array($cfg)) { te_fail(503, 'The scheduling service is not set up yet.'); }
    return $cfg;
}

function te_cfg(string $key, $default = null)
{
    $c = te_config();
    return array_key_exists($key, $c) && $c[$key] !== '' ? $c[$key] : $default;
}

/* ------------------------------------------------------------------ http */
function te_json($data, int $code = 200): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function te_fail(int $code, string $msg): void
{
    te_json(['ok' => false, 'error' => $msg], $code);
}

function te_body(int $max = 65536): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > $max) { te_fail(413, 'Request too large.'); }
    $d = json_decode($raw, true);
    if (!is_array($d)) { te_fail(400, 'Send JSON.'); }
    return $d;
}

/** Browsers always send Origin on cross-site POSTs; refuse any that is not us. */
function te_same_origin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') { return; }
    $host = parse_url($origin, PHP_URL_HOST);
    $mine = $_SERVER['HTTP_HOST'] ?? '';
    $mine = preg_replace('/:\d+$/', '', $mine);
    if (!$host || strcasecmp($host, $mine) !== 0) { te_fail(403, 'Not allowed.'); }
}

function te_is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

/* --------------------------------------------------------------- session */
function te_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) { return; }
    session_name('te_mgr');
    session_set_cookie_params([
        'lifetime' => 0, 'path' => '/', 'secure' => te_is_https(),
        'httponly' => true, 'samesite' => 'Lax',
    ]);
    session_start();
}

/** Returns the signed-in staff member or ends the request with 401. */
function te_require_staff(bool $write = false): array
{
    te_session();
    $u = $_SESSION['user'] ?? null;
    if (!is_array($u) || ($u['exp'] ?? 0) < time()) { te_fail(401, 'Sign in required.'); }
    if ($write) {
        te_same_origin();
        $tok = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($tok) || $tok === '' || !hash_equals($_SESSION['csrf'] ?? '', $tok)) {
            te_fail(403, 'Session expired. Reload the page.');
        }
    }
    return $u;
}

/* -------------------------------------------------------------------- db */
function te_db(): PDO
{
    static $db = null;
    if ($db) { return $db; }
    te_config();                       // refuse to run until config.php exists
    $dir = te_private_dir();
    if (!$dir) { te_fail(503, 'The scheduling service is not set up yet.'); }
    if (!is_dir($dir . '/data') && !@mkdir($dir . '/data', 0700, true)) {
        te_fail(500, 'Cannot create the data folder.');
    }
    $db = new PDO('sqlite:' . $dir . '/data/schedule.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $db->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    $db->exec(<<<SQL
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL, hour INTEGER NOT NULL,
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL,
  address TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created INTEGER NOT NULL, ended_at INTEGER,
  moved_day TEXT, moved_hour INTEGER
);
CREATE INDEX IF NOT EXISTS ix_appt_slot ON appointments(day, hour);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appt_id INTEGER NOT NULL REFERENCES appointments(id),
  sender TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appt_id INTEGER, kind TEXT NOT NULL, to_addr TEXT NOT NULL, name TEXT NOT NULL,
  subject TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL,
  status TEXT NOT NULL, error TEXT, sent_by TEXT
);
CREATE TABLE IF NOT EXISTS capacity (day TEXT PRIMARY KEY, cap INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ratelimit (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_rl ON ratelimit(ip, at);
CREATE TABLE IF NOT EXISTS ratelimit_hold (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_rlh ON ratelimit_hold(ip, at);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mfg TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Other',
  description TEXT NOT NULL DEFAULT '', price_cents INTEGER NOT NULL, qty INTEGER NOT NULL,
  listed INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS item_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_photo_item ON item_photos(item_id, pos);
CREATE TABLE IF NOT EXISTS holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL, item_name TEXT NOT NULL, item_mfg TEXT NOT NULL, qty INTEGER NOT NULL,
  first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created INTEGER NOT NULL, expires INTEGER NOT NULL, closed INTEGER
);
CREATE INDEX IF NOT EXISTS ix_hold_item ON holds(item_id, status, expires);
CREATE TABLE IF NOT EXISTS techs (member_id INTEGER PRIMARY KEY, name TEXT NOT NULL, added INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ratesheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL, sender TEXT NOT NULL, sent_by TEXT NOT NULL,
  location TEXT NOT NULL, kind TEXT NOT NULL, rate REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent', fail_reason TEXT,
  first_name TEXT, last_name TEXT, business_name TEXT, cust_email TEXT, phone TEXT,
  addr1 TEXT, addr2 TEXT, city TEXT, state TEXT, zip TEXT,
  want_copy INTEGER NOT NULL DEFAULT 0, invoices_emailed INTEGER NOT NULL DEFAULT 0,
  signature TEXT, signed_at INTEGER, ip TEXT,
  cw_company INTEGER, cw_contact INTEGER, cw_status TEXT,
  sent_at INTEGER NOT NULL, resent_at INTEGER, submitted_at INTEGER
);
CREATE TABLE IF NOT EXISTS ratelimit_rs (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ratelimit_contact (ip TEXT NOT NULL, at INTEGER NOT NULL);
SQL);
    // Columns added after the first release (safe to run on every request).
    $have = array_column($db->query('PRAGMA table_info(appointments)')->fetchAll(), 'name');
    foreach (['cw_ticket INTEGER', 'cw_error TEXT', 'cw_push TEXT', 'cw_notified INTEGER NOT NULL DEFAULT 0', 'tech_id INTEGER', 'tech_name TEXT', 'sched_entry INTEGER', 'cw_company INTEGER', 'cw_contact INTEGER'] as $def) {
        if (!in_array(strtok($def, ' '), $have, true)) { $db->exec('ALTER TABLE appointments ADD COLUMN ' . $def); }
    }
    return $db;
}

function te_setting(PDO $db, string $k, ?string $default = null): ?string
{
    $s = $db->prepare('SELECT v FROM settings WHERE k=?');
    $s->execute([$k]);
    $v = $s->fetchColumn();
    return $v === false ? $default : (string) $v;
}

function te_set_setting(PDO $db, string $k, string $v): void
{
    $db->prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')->execute([$k, $v]);
}

/** "Fri Dec 5, 11:00 AM" */
function te_when(string $day, int $hour): string
{
    return (new DateTimeImmutable($day))->format('D M j') . ', ' . ($hour % 12 ?: 12) . ':00 ' . ($hour < 12 ? 'AM' : 'PM');
}

/* ------------------------------------------------------------ scheduling */
function te_now_ms(): int { return (int) round(microtime(true) * 1000); }

function te_default_cap(PDO $db): int
{
    $v = $db->query("SELECT v FROM settings WHERE k='default_cap'")->fetchColumn();
    return $v === false ? TE_DEFAULT_CAP : max(0, min(TE_MAX_CAP, (int) $v));
}

function te_cap_of(PDO $db, string $day): int
{
    $s = $db->prepare('SELECT cap FROM capacity WHERE day=?');
    $s->execute([$day]);
    $v = $s->fetchColumn();
    return $v === false ? te_default_cap($db) : (int) $v;
}

function te_used(PDO $db, string $day, int $hour, ?int $exceptId = null): int
{
    $q = "SELECT COUNT(*) FROM appointments WHERE day=? AND hour=? AND status IN ('pending','asked','confirmed')";
    $p = [$day, $hour];
    if ($exceptId !== null) { $q .= ' AND id<>?'; $p[] = $exceptId; }
    $s = $db->prepare($q);
    $s->execute($p);
    return (int) $s->fetchColumn();
}

function te_confirmed(PDO $db, string $day, int $hour, ?int $exceptId = null): int
{
    $q = "SELECT COUNT(*) FROM appointments WHERE day=? AND hour=? AND status='confirmed'";
    $p = [$day, $hour];
    if ($exceptId !== null) { $q .= ' AND id<>?'; $p[] = $exceptId; }
    $s = $db->prepare($q);
    $s->execute($p);
    return (int) $s->fetchColumn();
}

function te_valid_day(string $day): bool
{
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $day)) { return false; }
    $d = DateTimeImmutable::createFromFormat('!Y-m-d', $day);
    return $d && $d->format('Y-m-d') === $day;
}

function te_is_weekday(string $day): bool
{
    $n = (int) (new DateTimeImmutable($day))->format('N');
    return $n >= 1 && $n <= 5;
}

/** A bookable slot: weekday, store hour, in the future, inside the window. */
function te_slot_ok(string $day, int $hour): bool
{
    if (!te_valid_day($day) || !te_is_weekday($day) || !in_array($hour, TE_HOURS, true)) { return false; }
    $start = new DateTimeImmutable($day . ' ' . sprintf('%02d:00', $hour));
    $now = new DateTimeImmutable('now');
    return $start > $now && $start < $now->modify('+' . TE_WEEKS_AHEAD . ' weeks');
}

function te_slot_free(PDO $db, string $day, int $hour, ?int $exceptId = null): bool
{
    if (function_exists('te_roster_left') && te_roster_left($db, $day, $hour, $exceptId) !== null) {
        return te_roster_left($db, $day, $hour, $exceptId) > 0;   // seats come from the technicians selected on Express
    }
    return te_used($db, $day, $hour, $exceptId) < te_cap_of($db, $day);
}

function te_clean(string $s, int $max): string
{
    $s = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $s) ?? '';
    $s = trim($s);
    return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
}


/* ------------------------------------------------------------- inventory */
/** Units of an item that are promised to customers right now (active, not yet expired). */
function te_held(PDO $db, int $itemId): int
{
    $s = $db->prepare("SELECT COALESCE(SUM(qty), 0) FROM holds WHERE item_id=? AND status='active' AND expires > ?");
    $s->execute([$itemId, te_now_ms()]);
    return (int) $s->fetchColumn();
}

/** Photos in display order: [{id, url}]. The first one is the main photo. */
function te_item_photos(PDO $db, int $itemId): array
{
    $s = $db->prepare('SELECT id FROM item_photos WHERE item_id=? ORDER BY pos, id');
    $s->execute([$itemId]);
    return array_map(fn($r) => ['id' => (int) $r['id'], 'url' => '/api/photo.php?id=' . (int) $r['id']], $s->fetchAll());
}

/** Validates a browser-shrunk photo sent as a data URL. Returns [mime, bytes] or ends the request. */
function te_decode_photo(string $data): array
{
    if (!preg_match('#^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$#', $data, $m)) { te_fail(400, 'That file is not a photo we can use. Use a JPG, PNG or WebP picture.'); }
    $bytes = base64_decode(preg_replace('/\s+/', '', $m[2]), true);
    if ($bytes === false || $bytes === '') { te_fail(400, 'That photo could not be read.'); }
    if (strlen($bytes) > TE_PHOTO_MAX) { te_fail(413, 'That photo is too large. Try a smaller picture.'); }
    $info = @getimagesizefromstring($bytes);
    $ok = ['image/jpeg' => IMAGETYPE_JPEG, 'image/png' => IMAGETYPE_PNG, 'image/webp' => IMAGETYPE_WEBP];
    if (!$info || ($info[2] ?? 0) !== $ok[$m[1]] || $info[0] > 4000 || $info[1] > 4000) { te_fail(400, 'That photo could not be read.'); }
    return [$m[1], $bytes];
}

function te_hold_when(int $ms): string
{
    return (new DateTimeImmutable('@' . intdiv($ms, 1000)))->setTimezone(new DateTimeZone('America/New_York'))->format('l, F j \\a\\t g:i A');
}
