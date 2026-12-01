<?php
declare(strict_types=1);

/*
 * Rate sheets for CodeBlue Technology Express.
 *
 * Staff send a customer a link in the Schedule Manager (no sales rep needed; "Walk-in" is
 * the default sender). The customer fills in their details, accepts the terms and signs.
 * A successful signature creates the company and contact in ConnectWise with the status
 * Active. There is no payment-on-file step: nothing is held for payment.
 */

const TE_RS_LOCATIONS = ['Warsaw', 'Richmond'];
const TE_RS_KINDS     = ['Commercial', 'Residential'];
const TE_RS_WALKIN    = 'Walk-in';

/** Sender choices: Walk-in first, then the people who send rate sheets (override with 'rs_reps' in config.php). */
function te_rs_reps(): array
{
    $reps = te_cfg('rs_reps', null);
    if (!is_array($reps) || !$reps) {
        $reps = ['Casey Mayes', 'Chester Sienko', 'Claire Hayden', 'Courtney Cruz', 'Daemian Caron', 'Jake Bradshaw', 'Kasie Van Fossen',
                 'Kevin Headley', 'Michael Bergamo', 'Moe Okeilli', 'Thomas Kimmitt', 'Trey Hayden', 'Walter Drew'];
    }
    return array_merge([TE_RS_WALKIN], array_values(array_filter($reps, 'is_string')));
}

function te_rs_rate(string $location): float
{
    $r = te_cfg('rs_rates', null);
    if (is_array($r) && isset($r[$location]) && is_numeric($r[$location])) { return round((float) $r[$location], 2); }
    return $location === 'Richmond' ? 180.00 : 173.25;
}

function te_rs_label(string $location): string { return $location === 'Richmond' ? 'Richmond' : 'Northern Neck (Warsaw)'; }

function te_rs_site(): string { return rtrim((string) te_cfg('site_base', 'https://codebluetechexpress.com'), '/'); }
function te_rs_link(string $token): string { return te_rs_site() . '/rate-sheet/?t=' . rawurlencode($token); }

/** The agreement the customer signs (the same wording CodeBlue Technology uses). */
function te_rs_legal(): string
{
    return "I agree to pay CodeBlue Technology for services performed in the amounts specified within this rate agreement.\n\n"
        . "Taxes, shipping, handling and other fees may apply. We reserve the right to cancel orders arising from pricing or other errors.\n\n"
        . "Acceptance and Incorporation by Reference This Order together with the Master Services Agreement and Service Attachments and other terms and conditions identified on Exhibit A, all of which are incorporated herein by reference (collectively, the \"Agreement\") is between CodeBlue Technology (sometimes referred to as \"we,\" \"us,\" \"our,\" \"CBT,\" or \"Provider\"), and the customer identified on the Order (sometimes referred to as \"you,\" \"your,\" or \"Client\"). This Agreement is effective as of the date the Client accepts the Order (the \"Effective Date\").\n\n"
        . "By signing or accepting this Order, Client acknowledges, represents, and warrants that it has read and agrees to the terms and conditions identified on Exhibit A to this Order which are incorporated as if fully set forth herein. The parties hereby agree that electronic signatures to this Order shall be relied upon and will bind them to the obligations stated herein. Each party hereby warrants and represents that it has the express authority to execute this Agreement(s). Provider may make changes to the Agreement at any time. If there are changes, Provider will revise the date at the top of the document. Provider may or may not provide Client with additional notice regarding such changes. Client should review the terms and conditions regularly. Unless otherwise noted, the amended terms and conditions will be effective immediately, and your continued use of the Services thereafter constitutes your acceptance of the changes.\n\n"
        . "If you do not agree to the amended terms and conditions, you must stop using the Services immediately. Please note, you may incur a termination fee or other third-party fees, if applicable. You may access the current version of the terms and conditions at any time by visiting https://codebluetechnology.com/legal. The parties, acting through their authorized officers, hereby execute this Agreement.";
}

function te_rs_checkbox(): string
{
    return 'By signing below or clicking, Client acknowledges, represents and warrants that it has read and agrees to the terms and conditions in the following documents, which are incorporated herein by reference and can be found on Exhibit A in the PDF Version of any subsequent proposal.';
}

function te_rs_row(PDO $db, string $token): ?array
{
    $q = $db->prepare('SELECT * FROM ratesheets WHERE token=?');
    $q->execute([$token]);
    return $q->fetch() ?: null;
}

/* ---------------- the email the customer receives ---------------- */

function te_rs_email_html(string $location, float $rate, string $link): string
{
    $e = static fn (string $s): string => htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    $label = te_rs_label($location);
    $f = 'font-family:Arial,Helvetica,sans-serif;';
    $item = static fn (string $t, string $d): string =>
        '<div style="padding:10px 0;border-bottom:1px solid #E2E5EA;"><div style="font-size:13.5px;' . 'font-family:Arial,Helvetica,sans-serif;' . 'color:#1B2030;font-weight:700;">' . htmlspecialchars($t, ENT_QUOTES, 'UTF-8') . '</div>'
        . '<div style="margin-top:2px;font-size:12.5px;font-family:Arial,Helvetica,sans-serif;color:#5A6472;">' . htmlspecialchars($d, ENT_QUOTES, 'UTF-8') . '</div></div>';
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your CodeBlue Technology Express Rate Sheet</title></head>'
        . '<body style="margin:0;padding:0;background:#F4F5F7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5F7;padding:24px 0;"><tr><td align="center">'
        . '<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:640px;max-width:640px;background:#FFFFFF;border-radius:8px;border:1px solid #E2E5EA;">'
        . '<tr><td style="padding:24px 24px 20px 24px;border-bottom:3px solid #00235d;"><img src="' . $e(te_rs_site()) . '/assets/img/logo-full.png" width="200" alt="CodeBlue Technology Express" style="display:block;height:auto;width:200px;border:0;"></td></tr>'
        . '<tr><td style="padding:20px 24px 8px 24px;"><div style="font-size:20px;' . $f . 'font-weight:800;color:#00235d;">Thank you for choosing CodeBlue Technology Express</div>'
        . '<div style="margin-top:8px;font-size:13px;' . $f . 'color:#5A6472;">Below is our rate structure for ' . $e($label) . '. Please review it, then complete the short form so we can set up your account.</div></td></tr>'
        . '<tr><td style="padding:0;"><div style="background:#00235d;padding:8px 16px;"><span style="color:#FFFFFF;font-size:12px;' . $f . 'font-weight:700;letter-spacing:.06em;text-transform:uppercase;">Rate information, time and materials</span></div>'
        . '<div style="padding:4px 16px 0 16px;"><div style="padding:12px 0;border-bottom:1px solid #E2E5EA;"><div style="color:#00235d;font-size:22px;' . $f . 'font-weight:800;">$' . $e(number_format($rate, 2)) . ' <span style="font-size:13px;font-weight:400;color:#5A6472;">per hour, ' . $e($label) . '</span></div></div>'
        . $item('Onsite Service', '1-hour minimum, 30-minute increments thereafter.')
        . $item('Remote Service', '30-minute minimum, 30-minute increments thereafter.')
        . $item('After-Hour Emergency Support', '2-hour minimum, 1.5x your hourly rate (before 8am and after 5pm).')
        . $item('Holidays', '2-hour minimum, 2x your hourly rate.')
        . $item('Travel', 'Time billed for 1 direction only, for distances equal to or greater than 20 miles.')
        . '</div></td></tr>'
        . '<tr><td style="padding:20px 24px;"><div style="font-size:14px;' . $f . 'font-weight:700;color:#1B2030;margin-bottom:6px;">Payment terms</div>'
        . '<div style="font-size:12.5px;' . $f . 'color:#33394A;line-height:1.5;">Per-hour work is invoiced upon completion of the work. If you have any questions about our rate structure, or would like to learn more about the lower rates that come with our Service Agreements, just reply to this email or call us.</div></td></tr>'
        . '<tr><td style="padding:4px 24px 24px 24px;text-align:center;"><a href="' . $e($link) . '" style="display:inline-block;background:#00235d;color:#FFFFFF;text-decoration:none;' . $f . 'font-size:14px;font-weight:700;padding:14px 28px;border-radius:6px;">Complete your rate sheet and sign up</a>'
        . '<div style="margin-top:10px;font-size:11.5px;' . $f . 'color:#8A93A3;">Please confirm that you understand our rate structure by filling in, signing and submitting the form at the link above.</div></td></tr>'
        . '<tr><td style="padding:16px 24px;background:#F4F5F7;border-top:1px solid #E2E5EA;text-align:center;"><div style="font-size:11.5px;' . $f . 'color:#7A8393;">CodeBlue Technology Express &nbsp;|&nbsp; 5020 Richmond Rd. Suite B, Warsaw, VA &nbsp;|&nbsp; (804) 456-4500</div></td></tr>'
        . '</table></td></tr></table></body></html>';
}

function te_rs_notice_html(array $s): string
{
    $e = static fn ($v): string => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
    $row = static fn (string $l, string $v): string => '<tr><td style="padding:4px 12px 4px 0;color:#5A6472;font-size:13px;font-family:Arial,Helvetica,sans-serif;vertical-align:top;white-space:nowrap;"><strong style="color:#33394A;">' . $l . ':</strong></td><td style="padding:4px 0;color:#33394A;font-size:13px;font-family:Arial,Helvetica,sans-serif;">' . $v . '</td></tr>';
    $addr = trim($s['addr1'] . ($s['addr2'] !== '' ? ', ' . $s['addr2'] : '') . ', ' . $s['city'] . ', ' . $s['state'] . ' ' . $s['zip']);
    $cw = $s['cw_ok']
        ? '<span style="color:#1D6A2E;">Company #' . (int) $s['cw_company'] . ' and contact #' . (int) $s['cw_contact'] . ', status ' . $e($s['cw_status']) . '</span>'
        : '<span style="color:#A6362B;"><strong>Not finished:</strong> ' . $e($s['fail_reason']) . ' Open the Schedule Manager > Rate sheets and press Retry.</span>';
    $rows = $row('Name', $e($s['first_name'] . ' ' . $s['last_name']))
        . ($s['business_name'] !== '' ? $row('Business', $e($s['business_name'])) : '')
        . $row('Email', $e($s['email'])) . $row('Phone', $e($s['phone'])) . $row('Address', $e($addr))
        . $row('Location', $e($s['location']) . ' ($' . number_format((float) $s['rate'], 2) . '/hr)') . $row('Account type', $e($s['kind']))
        . $row('Wants emailed invoices', $s['invoices_emailed'] ? 'Yes' : 'No') . $row('Sent by', $e($s['sender'])) . $row('ConnectWise', $cw);
    return '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px;background:#F4F5F7;font-family:Arial,Helvetica,sans-serif;"><div style="max-width:640px;background:#fff;border:1px solid #E2E5EA;border-radius:8px;">'
        . '<div style="padding:18px 24px;border-bottom:3px solid #00235d;font-size:18px;font-weight:800;color:#00235d;">' . ($s['cw_ok'] ? 'New rate sheet sign up' : 'Rate sheet signed, ConnectWise needs attention') . '</div>'
        . '<div style="padding:16px 24px;"><table role="presentation" cellpadding="0" cellspacing="0">' . $rows . '</table></div></div></body></html>';
}

function te_rs_copy_html(array $s): string
{
    $e = static fn ($v): string => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
    $addr = trim($s['addr1'] . ($s['addr2'] !== '' ? ', ' . $s['addr2'] : '') . ', ' . $s['city'] . ', ' . $s['state'] . ' ' . $s['zip']);
    return '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px;background:#F4F5F7;font-family:Arial,Helvetica,sans-serif;color:#33394A;"><div style="max-width:640px;background:#fff;border:1px solid #E2E5EA;border-radius:8px;">'
        . '<div style="padding:18px 24px;border-bottom:3px solid #00235d;font-size:18px;font-weight:800;color:#00235d;">Your CodeBlue Technology Express rate sheet</div><div style="padding:16px 24px;font-size:13px;line-height:1.6;">'
        . '<p>Thank you, ' . $e($s['first_name']) . '. We have received your signed rate sheet and set up your account. This copy is for your records.</p>'
        . '<p><strong>' . $e($s['business_name'] !== '' ? $s['business_name'] : $s['first_name'] . ' ' . $s['last_name']) . '</strong><br>' . $e($addr) . '<br>' . $e($s['phone']) . '<br>' . $e($s['email']) . '</p>'
        . '<p><strong>Rate:</strong> $' . $e(number_format((float) $s['rate'], 2)) . ' per hour, ' . $e(te_rs_label($s['location'])) . ' (' . $e($s['kind']) . ').<br>Per-hour work is invoiced upon completion of the work.</p>'
        . '<p style="font-size:11.5px;color:#5A6472;white-space:pre-wrap;">' . $e(te_rs_legal()) . '</p></div></div></body></html>';
}

/* ---------------- ConnectWise: company and contact, status Active ---------------- */

function te_rs_account_id(string $name, int $max = 41): string
{
    $c = trim((string) preg_replace('/\s+/', ' ', (string) preg_replace('/[^A-Za-z0-9 ]+/', '', $name)));
    if ($c === '') { $c = 'Account'; }
    return mb_strlen($c) <= $max ? $c : mb_substr(str_replace(' ', '', $c), 0, $max);
}

function te_rs_state(string $state): string
{
    $k = strtoupper(trim(str_replace('.', '', $state)));
    static $names = ['ALABAMA'=>'AL','ALASKA'=>'AK','ARIZONA'=>'AZ','ARKANSAS'=>'AR','CALIFORNIA'=>'CA','COLORADO'=>'CO','CONNECTICUT'=>'CT','DELAWARE'=>'DE','DISTRICT OF COLUMBIA'=>'DC','FLORIDA'=>'FL','GEORGIA'=>'GA','HAWAII'=>'HI','IDAHO'=>'ID','ILLINOIS'=>'IL','INDIANA'=>'IN','IOWA'=>'IA','KANSAS'=>'KS','KENTUCKY'=>'KY','LOUISIANA'=>'LA','MAINE'=>'ME','MARYLAND'=>'MD','MASSACHUSETTS'=>'MA','MICHIGAN'=>'MI','MINNESOTA'=>'MN','MISSISSIPPI'=>'MS','MISSOURI'=>'MO','MONTANA'=>'MT','NEBRASKA'=>'NE','NEVADA'=>'NV','NEW HAMPSHIRE'=>'NH','NEW JERSEY'=>'NJ','NEW MEXICO'=>'NM','NEW YORK'=>'NY','NORTH CAROLINA'=>'NC','NORTH DAKOTA'=>'ND','OHIO'=>'OH','OKLAHOMA'=>'OK','OREGON'=>'OR','PENNSYLVANIA'=>'PA','RHODE ISLAND'=>'RI','SOUTH CAROLINA'=>'SC','SOUTH DAKOTA'=>'SD','TENNESSEE'=>'TN','TEXAS'=>'TX','UTAH'=>'UT','VERMONT'=>'VT','VIRGINIA'=>'VA','WASHINGTON'=>'WA','WEST VIRGINIA'=>'WV','WISCONSIN'=>'WI','WYOMING'=>'WY'];
    return $names[$k] ?? ($k === '' ? trim($state) : (strlen($k) === 2 ? $k : trim($state)));
}

/** The ConnectWise "Active" company status id (looked up by name, cached; id 1 if it cannot be found). */
function te_rs_active_id(PDO $db): int
{
    $cached = (int) te_setting($db, 'cw_active_status', '0');
    if ($cached > 0) { return $cached; }
    $id = 1;
    try {
        $rows = te_cw_call('GET', '/company/companyStatuses?fields=' . rawurlencode('id,name') . '&conditions=' . rawurlencode('name="Active"'));
        if (isset($rows[0]['id'])) { $id = (int) $rows[0]['id']; }
    } catch (Throwable $e) { error_log('te rs status lookup: ' . $e->getMessage()); }
    te_set_setting($db, 'cw_active_status', (string) $id);
    return $id;
}

/** Every Express rate sheet starts in the "Warsaw" territory (config 'rs_territory_name' changes the name). */
function te_rs_territory(): int
{
    $text = (string) te_cfg('rs_territory_name', 'Warsaw');
    try {
        $rows = te_cw_call('GET', '/company/territories?fields=' . rawurlencode('id,name') . '&conditions=' . rawurlencode('name like "%' . str_replace('"', '', $text) . '%"'));
        foreach ($rows as $r) { if (isset($r['id']) && strcasecmp((string) ($r['name'] ?? ''), $text) === 0) { return (int) $r['id']; } }
        if (isset($rows[0]['id'])) { return (int) $rows[0]['id']; }
    } catch (Throwable $e) { error_log('te rs territory: ' . $e->getMessage()); }
    return (int) te_cfg('rs_territory_id', 45);
}

/**
 * Creates (or finishes creating) a ConnectWise company and contact: Active, Warsaw territory, named for the person.
 * $p: name, first, last, addr1, addr2, city, state, zip, phone, email, company, contact, title, terms (bool).
 * $save('company'|'contact', id) is called the moment each id exists, so a retry never makes a second company.
 * Throws on failure. Returns ['company','contact','status'].
 */
function te_cw_account(PDO $db, array $p, callable $save): array
{
    if (!te_cw_enabled()) { throw new RuntimeException('ConnectWise is not connected on this server: ' . te_cw_why()); }
    $name = $p['name'];
    $active = te_rs_active_id($db);
    $company = (int) ($p['company'] ?? 0);

    if (!$company) {
        $body = [
            'identifier' => te_rs_account_id($name), 'name' => $name, 'country' => ['id' => 1], 'status' => ['id' => $active],
            'site' => ['name' => 'Main'], 'territory' => ['id' => te_rs_territory()],
            'accountNumber' => te_rs_account_id($name), 'dateAcquired' => gmdate('Y-m-d\T00:00:00\Z'),
            'addressLine1' => $p['addr1'], 'city' => $p['city'], 'state' => te_rs_state((string) $p['state']), 'zip' => $p['zip'],
        ];
        if (($p['addr2'] ?? '') !== '') { $body['addressLine2'] = $p['addr2']; }
        $field = !empty($p['terms']) ? (int) te_cfg('rs_terms_field_id', 34) : 0;   // "Terms Renewal Date": sign-up date plus a year
        if ($field > 0) { $body['customFields'] = [['id' => $field, 'value' => gmdate('Y-m-d\T00:00:00\Z', strtotime('+365 days'))]]; }
        for ($try = 1;; $try++) {
            try { $made = te_cw_call('POST', '/company/companies', $body); break; }
            catch (RuntimeException $e) {
                if ($try >= 5 || !preg_match('/identifier|exist|already|unique/i', $e->getMessage())) { throw $e; }
                $suffix = ' ' . ($try + 1);
                $body['identifier'] = $body['accountNumber'] = te_rs_account_id($name, 41 - strlen($suffix)) . $suffix;
            }
        }
        if (empty($made['id'])) { throw new RuntimeException('ConnectWise did not return the new company.'); }
        $company = (int) $made['id'];
        $save('company', $company);
        $member = (int) te_cfg('rs_team_member', 202);   // account manager and sales rep on the new company
        if ($member > 0) {
            foreach ([['teamRole' => ['id' => 3], 'salesFlag' => true], ['teamRole' => ['id' => 1], 'accountManagerFlag' => true]] as $t) {
                try { te_cw_call('POST', '/company/companies/' . $company . '/teams', $t + ['member' => ['id' => $member]]); }
                catch (Throwable $e) { error_log('te cw team: ' . $e->getMessage()); }
            }
        }
    }

    $contact = (int) ($p['contact'] ?? 0);
    if (!$contact) {
        $c = te_cw_call('POST', '/company/contacts', ['firstName' => $p['first'], 'lastName' => $p['last'], 'company' => ['id' => $company], 'title' => $p['title'], 'types' => [['id' => 3]]]);
        if (empty($c['id'])) { throw new RuntimeException('ConnectWise did not return the new contact.'); }
        $contact = (int) $c['id'];
        $save('contact', $contact);
        foreach ([[2, 'Phone', (string) $p['phone']], [1, 'Email', (string) $p['email']]] as [$type, $kind, $val]) {
            if ($val === '') { continue; }
            try { te_cw_call('POST', '/company/contacts/' . $contact . '/communications', ['type' => ['id' => $type], 'value' => $val, 'communicationType' => $kind, 'defaultFlag' => true]); }
            catch (Throwable $e) { error_log('te cw contact ' . $kind . ': ' . $e->getMessage()); }
        }
    }

    // Make sure the account really is Active (a create-time status can be overridden by ConnectWise rules).
    $status = '';
    try {
        $st = te_cw_call('GET', '/company/companies/' . $company . '?fields=' . rawurlencode('id,status'));
        $status = (string) ($st['status']['name'] ?? '');
        if (stripos($status, 'active') !== 0) {
            te_cw_call('PATCH', '/company/companies/' . $company, [['op' => 'replace', 'path' => '/status', 'value' => ['id' => $active]]]);
            $st = te_cw_call('GET', '/company/companies/' . $company . '?fields=' . rawurlencode('id,status'));
            $status = (string) ($st['status']['name'] ?? '');
        }
    } catch (Throwable $e) { error_log('te cw status check: ' . $e->getMessage()); }
    return ['company' => $company, 'contact' => $contact, 'status' => $status !== '' ? $status : 'Active'];
}

/** Rate sheet row -> company and contact. */
function te_rs_create_cw(PDO $db, array $r): array
{
    $id = (int) $r['id'];
    return te_cw_account($db, [
        'name' => trim($r['first_name'] . ' ' . $r['last_name']), 'first' => $r['first_name'], 'last' => $r['last_name'],   // the customer's name is the company name
        'addr1' => $r['addr1'], 'addr2' => (string) $r['addr2'], 'city' => $r['city'], 'state' => $r['state'], 'zip' => $r['zip'],
        'phone' => $r['phone'], 'email' => $r['cust_email'], 'company' => $r['cw_company'], 'contact' => $r['cw_contact'], 'title' => 'Rate Sheet Sign Up', 'terms' => true,
    ], function (string $k, int $v) use ($db, $id): void {
        $db->prepare('UPDATE ratesheets SET cw_' . $k . '=? WHERE id=?')->execute([$v, $id]);
    });
}

/** "First Middle Last" -> [first, last]; one word -> [word, '']. */
function te_split_name(string $name): array
{
    $name = trim((string) preg_replace('/\s+/', ' ', $name));
    $i = strrpos($name, ' ');
    return $i === false ? [$name, ''] : [substr($name, 0, $i), substr($name, $i + 1)];
}

/** "12 Water St, Warsaw, VA 22572" -> parts when it reads that way; otherwise the whole text is line 1. */
function te_split_address(string $a): array
{
    $a = trim((string) preg_replace('/\s+/', ' ', $a));
    if (preg_match('/^(.+?),\s*([^,]+),\s*([A-Za-z]{2}|[A-Za-z .]{4,})\.?,?\s+(\d{5})(?:-\d{4})?$/', $a, $m)) {
        return ['addr1' => trim($m[1]), 'city' => trim($m[2]), 'state' => trim($m[3]), 'zip' => $m[4]];
    }
    return ['addr1' => $a, 'city' => '', 'state' => '', 'zip' => ''];
}

/** An earlier account for this email (an approved visit, or a signed rate sheet): [company, contact] or null. */
function te_appt_existing(PDO $db, int $apptId, string $email): ?array
{
    $email = strtolower(trim($email));
    if ($email === '') { return null; }
    $f = $db->prepare('SELECT cw_company, cw_contact FROM appointments WHERE lower(email)=? AND cw_company IS NOT NULL AND id<>? ORDER BY id DESC LIMIT 1');
    $f->execute([$email, $apptId]);
    $old = $f->fetch();
    if (!$old) {
        $f = $db->prepare("SELECT cw_company, cw_contact FROM ratesheets WHERE lower(cust_email)=? AND cw_company IS NOT NULL AND status IN ('signed','failed') ORDER BY id DESC LIMIT 1");
        $f->execute([$email]);
        $old = $f->fetch();
    }
    return $old ? [(int) $old['cw_company'], (int) $old['cw_contact']] : null;
}

/** What the console shows for the "create the company" step of an approval (editable there). */
function te_appt_acct(PDO $db, array $a): array
{
    [$first, $last] = te_split_name((string) $a['name']);
    $ex = $a['cw_company'] ? [(int) $a['cw_company'], (int) $a['cw_contact']] : te_appt_existing($db, (int) $a['id'], (string) $a['email']);
    return ['name' => trim((string) $a['name']), 'first' => $first, 'last' => $last, 'phone' => (string) $a['phone'], 'email' => (string) $a['email'], 'addr2' => '',
            'company' => $ex[0] ?? 0, 'contact' => $ex[1] ?? 0, 'territory' => (string) te_cfg('rs_territory_name', 'Warsaw')] + te_split_address((string) $a['address']);
}

/**
 * Step 1 of approving a visit: the customer becomes a ConnectWise company (named for them, Active, Warsaw territory)
 * and contact. $in holds what the manager confirmed on screen. An existing account is reused, never duplicated.
 * Returns the result of te_cw_account; throws on failure (ids already created stay saved, so a retry resumes).
 */
function te_appt_make_account(PDO $db, array $a, array $in): array
{
    $id = (int) $a['id'];
    $d = te_appt_acct($db, $a);
    $pick = static fn (string $k, int $max = 100): string => ($v = trim((string) ($in[$k] ?? ''))) !== '' ? mb_substr($v, 0, $max) : (string) $d[$k];
    if ($d['company'] === 0 && $pick('name') === '') { throw new RuntimeException('Enter the company name.'); }
    $res = te_cw_account($db, [
        'name' => $pick('name'), 'first' => $pick('first', 60), 'last' => $pick('last', 60), 'phone' => $pick('phone', 40), 'email' => $pick('email', 120),
        'addr1' => $pick('addr1'), 'addr2' => $pick('addr2'), 'city' => $pick('city', 60), 'state' => $pick('state', 30), 'zip' => $pick('zip', 12),
        'company' => $d['company'], 'contact' => $d['contact'], 'title' => 'Express Visit', 'terms' => false,
    ], function (string $k, int $v) use ($db, $id): void { $db->prepare('UPDATE appointments SET cw_' . $k . '=? WHERE id=?')->execute([$v, $id]); });
    $db->prepare('UPDATE appointments SET cw_company=?, cw_contact=? WHERE id=?')->execute([$res['company'], $res['contact'], $id]);
    return $res + ['reused' => $d['company'] > 0];
}

/**
 * Runs ConnectWise for a signed sheet and records the result. Never throws: a failure leaves the sheet
 * 'failed' with the reason, everything the customer typed kept, and the team is told by email.
 * Returns true when the account is in ConnectWise.
 */
function te_rs_finish(PDO $db, int $id): bool
{
    $q = $db->prepare('SELECT * FROM ratesheets WHERE id=?'); $q->execute([$id]);
    $r = $q->fetch();
    $ok = false; $reason = '';
    try {
        $res = te_rs_create_cw($db, $r);
        $db->prepare("UPDATE ratesheets SET status='signed', fail_reason=NULL, cw_company=?, cw_contact=?, cw_status=? WHERE id=?")->execute([$res['company'], $res['contact'], $res['status'], $id]);
        $ok = true;
    } catch (Throwable $e) {
        $reason = $e->getMessage();
        error_log('te rs connectwise (sheet ' . $id . '): ' . $reason);
        $db->prepare("UPDATE ratesheets SET status='failed', fail_reason=? WHERE id=?")->execute([substr($reason, 0, 300), $id]);
    }
    $q->execute([$id]);
    $r = $q->fetch();
    $s = ['first_name' => $r['first_name'], 'last_name' => $r['last_name'], 'business_name' => (string) $r['business_name'], 'email' => $r['cust_email'], 'phone' => $r['phone'],
          'addr1' => $r['addr1'], 'addr2' => (string) $r['addr2'], 'city' => $r['city'], 'state' => $r['state'], 'zip' => $r['zip'], 'location' => $r['location'], 'kind' => $r['kind'],
          'rate' => $r['rate'], 'invoices_emailed' => (int) $r['invoices_emailed'], 'sender' => $r['sender'], 'cw_ok' => $ok, 'cw_company' => $r['cw_company'], 'cw_contact' => $r['cw_contact'],
          'cw_status' => $r['cw_status'], 'fail_reason' => $reason];
    $name = $r['first_name'] . ' ' . $r['last_name'];
    $to = array_filter(array_merge([(string) te_cfg('notice_to', 'express@codebluetechnology.com')], (array) te_cfg('notify_to', [])), 'is_string');
    foreach (array_unique($to) as $addr) {
        try { te_send_mail($addr, 'CodeBlue Express', ($ok ? 'New rate sheet sign up: ' : 'ACTION NEEDED, rate sheet signed but ConnectWise failed: ') . $name, te_rs_notice_html($s), true); }
        catch (Throwable $e) { error_log('te rs notice: ' . $e->getMessage()); }
    }
    if ($ok && (int) $r['want_copy'] === 1) {
        try { te_send_mail((string) $r['cust_email'], $r['first_name'] . ' ' . $r['last_name'], 'Your CodeBlue Technology Express rate sheet', te_rs_copy_html($s), true); }
        catch (Throwable $e) { error_log('te rs copy: ' . $e->getMessage()); }
    }
    return $ok;
}
