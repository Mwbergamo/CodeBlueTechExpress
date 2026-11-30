<?php
declare(strict_types=1);

/*
 * Technicians on Express, and who is free when.
 *
 * Michael picks which ConnectWise members take Express visits (table `techs`).
 * A technician is FREE for an hour when none of their ConnectWise schedule entries
 * (any board, any type, the same calendar the Dispatch portal shows) overlap that
 * hour and no other Express visit is already assigned to them then. The seats on the
 * public calendar are the number of free technicians, less requests still waiting for
 * a decision. A confirmed visit becomes a schedule entry on the chosen technician,
 * which makes them busy in ConnectWise too, so it is never counted twice.
 *
 * With no technicians selected, or when ConnectWise cannot be reached and nothing
 * was cached, the older manual "technicians per day" capacity applies.
 */

const TE_TZ = 'America/New_York';

/** [memberId => name] of the technicians selected for Express. */
function te_roster(PDO $db): array
{
    $out = [];
    foreach ($db->query('SELECT member_id, name FROM techs ORDER BY name COLLATE NOCASE') as $r) { $out[(int) $r['member_id']] = (string) $r['name']; }
    return $out;
}

function te_roster_on(PDO $db): bool { return te_cw_enabled() && count(te_roster($db)) > 0; }

/** Active ConnectWise members for the picker: [['id'=>, 'name'=>, 'ident'=>], ...]. */
function te_cw_members(): array
{
    $rows = te_cw_call('GET', '/system/members?pageSize=1000&fields=' . rawurlencode('id,identifier,firstName,lastName')
        . '&conditions=' . rawurlencode('inactiveFlag=false'));
    $out = [];
    foreach ($rows as $r) {
        if (!isset($r['id'])) { continue; }
        $name = trim((string) ($r['firstName'] ?? '') . ' ' . (string) ($r['lastName'] ?? ''));
        $out[] = ['id' => (int) $r['id'], 'name' => $name !== '' ? $name : (string) ($r['identifier'] ?? 'Member ' . $r['id']), 'ident' => (string) ($r['identifier'] ?? '')];
    }
    usort($out, fn($a, $b) => strcasecmp($a['name'], $b['name']));
    return $out;
}

function te_utc(int $ts): string { return gmdate('Y-m-d\TH:i:s\Z', $ts); }

/** [startTs, endTs] of a store hour (New York time). */
function te_block_ts(string $day, int $hour): array
{
    $s = (new DateTimeImmutable($day . sprintf(' %02d:00', $hour), new DateTimeZone(TE_TZ)))->getTimestamp();
    return [$s, $s + 3600];
}

function te_roster_invalidate(PDO $db): void
{
    $db->prepare("DELETE FROM settings WHERE k='cw_busy'")->execute();
    unset($GLOBALS['te_busy_memo']);
}

/** Pulls every schedule entry of the selected technicians for the booking window. */
function te_cw_fetch_busy(array $ids, int $from, int $to): array
{
    $cond = 'member/id in (' . implode(',', array_map('intval', $ids)) . ') and dateStart<[' . te_utc($to) . '] and dateEnd>[' . te_utc($from) . ']';
    $busy = array_fill_keys($ids, []);
    for ($page = 1; $page <= 8; $page++) {
        $rows = te_cw_call('GET', '/schedule/entries?pageSize=1000&page=' . $page . '&fields=' . rawurlencode('id,member/id,dateStart,dateEnd')
            . '&conditions=' . rawurlencode($cond));
        foreach ($rows as $r) {
            $m = (int) ($r['member']['id'] ?? 0);
            $s = isset($r['dateStart']) ? strtotime((string) $r['dateStart']) : false;
            $e = isset($r['dateEnd']) ? strtotime((string) $r['dateEnd']) : false;
            if (!$m || $s === false || !isset($busy[$m])) { continue; }
            $busy[$m][] = [$s, $e === false || $e <= $s ? $s + 3600 : $e, (int) ($r['id'] ?? 0)];
        }
        if (count($rows) < 1000) { break; }
    }
    return $busy;
}

/**
 * Busy times per selected technician [memberId => [[start, end, entryId], ...]], cached for
 * a minute and a half. Returns null when there is no roster, or ConnectWise cannot be
 * reached and nothing is cached (callers then use the manual capacity).
 */
function te_roster_busy(PDO $db, bool $fresh = false): ?array
{
    if (!$fresh && array_key_exists('te_busy_memo', $GLOBALS)) { return $GLOBALS['te_busy_memo']; }
    $ids = array_keys(te_roster($db));
    sort($ids);
    if (!$ids || !te_cw_enabled()) { return $GLOBALS['te_busy_memo'] = null; }
    $raw = json_decode((string) te_setting($db, 'cw_busy', ''), true);
    $fits = is_array($raw) && ($raw['ids'] ?? null) === $ids && is_array($raw['e'] ?? null);
    $ttl = (int) (te_cw_cfg()['busy_seconds'] ?? 90);
    if (!$fresh && $fits && time() - (int) $raw['at'] < $ttl) {
        $e = [];
        foreach ($raw['e'] as $m => $list) { $e[(int) $m] = $list; }
        return $GLOBALS['te_busy_memo'] = $e;
    }
    try {
        $from = strtotime('today 00:00 ' . TE_TZ) - 86400;
        $to = $from + (TE_WEEKS_AHEAD * 7 + 3) * 86400;
        $e = te_cw_fetch_busy($ids, $from, $to);
        te_set_setting($db, 'cw_busy', json_encode(['at' => time(), 'ids' => $ids, 'e' => $e]));
        te_set_setting($db, 'cw_busy_err', '');
        return $GLOBALS['te_busy_memo'] = $e;
    } catch (Throwable $ex) {
        error_log('te busy: ' . $ex->getMessage());
        te_set_setting($db, 'cw_busy_err', 'Technician calendars could not be read from ConnectWise (' . $ex->getMessage() . ').');
        if ($fits) {
            $e = [];
            foreach ($raw['e'] as $m => $list) { $e[(int) $m] = $list; }
            return $GLOBALS['te_busy_memo'] = $e;   // last known calendars
        }
        return $GLOBALS['te_busy_memo'] = null;
    }
}

/** Technicians (id => name) with nothing on their ConnectWise calendar or Express assignments that hour. */
function te_free_techs(PDO $db, string $day, int $hour, ?int $exceptId = null, bool $fresh = false): ?array
{
    $busy = te_roster_busy($db, $fresh);
    if ($busy === null) { return null; }
    [$bs, $be] = te_block_ts($day, $hour);
    $own = null;
    if ($exceptId !== null) {
        $q = $db->prepare('SELECT sched_entry FROM appointments WHERE id=?'); $q->execute([$exceptId]);
        $own = (int) $q->fetchColumn();
    }
    $local = $db->prepare("SELECT tech_id FROM appointments WHERE day=? AND hour=? AND tech_id IS NOT NULL AND status IN ('confirmed','pending','asked')" . ($exceptId !== null ? ' AND id<>?' : ''));
    $local->execute($exceptId !== null ? [$day, $hour, $exceptId] : [$day, $hour]);
    $taken = array_map('intval', array_column($local->fetchAll(), 'tech_id'));
    $free = [];
    foreach (te_roster($db) as $id => $name) {
        if (in_array($id, $taken, true)) { continue; }
        $isBusy = false;
        foreach ($busy[$id] ?? [] as [$s, $e, $eid]) {
            if ($own && $eid === $own) { continue; }          // the visit being moved does not block itself
            if ($s < $be && $e > $bs) { $isBusy = true; break; }
        }
        if (!$isBusy) { $free[$id] = $name; }
    }
    return $free;
}

/** Seats for one hour as the console counts them: free technicians plus visits already assigned to someone. */
function te_eff_cap(PDO $db, string $day, int $hour, ?int $exceptId = null): ?int
{
    if (!te_roster_on($db)) { return null; }
    $c = $db->prepare('SELECT cap FROM capacity WHERE day=?'); $c->execute([$day]);
    $closed = $c->fetchColumn();
    if ($closed !== false && (int) $closed === 0) { return 0; }       // a day closed by hand stays closed
    $free = te_free_techs($db, $day, $hour, $exceptId);
    if ($free === null) { return null; }
    $a = $db->prepare("SELECT COUNT(*) FROM appointments WHERE day=? AND hour=? AND tech_id IS NOT NULL AND status IN ('pending','asked','confirmed')" . ($exceptId !== null ? ' AND id<>?' : ''));
    $a->execute($exceptId !== null ? [$day, $hour, $exceptId] : [$day, $hour]);
    return count($free) + (int) $a->fetchColumn();
}

/** Seats still open to book that hour, or null when the roster is not in use (manual capacity applies). */
function te_roster_left(PDO $db, string $day, int $hour, ?int $exceptId = null): ?int
{
    $cap = te_eff_cap($db, $day, $hour, $exceptId);
    return $cap === null ? null : $cap - te_used($db, $day, $hour, $exceptId);
}

/** {"YYYY-MM-DD|H": seats} for the console, for every store hour over the booking window. */
function te_hour_caps(PDO $db): array
{
    $out = [];
    if (!te_roster_on($db) || te_roster_busy($db) === null) { return $out; }
    $d = new DateTimeImmutable('today');
    for ($i = 0; $i <= TE_WEEKS_AHEAD * 7; $i++, $d = $d->modify('+1 day')) {
        $day = $d->format('Y-m-d');
        if (!te_is_weekday($day)) { continue; }
        foreach (TE_HOURS as $h) {
            $c = te_eff_cap($db, $day, $h);
            if ($c !== null) { $out[$day . '|' . $h] = $c; }
        }
    }
    return $out;
}
