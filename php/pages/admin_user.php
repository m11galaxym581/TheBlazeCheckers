<?php
declare(strict_types=1);

$ctx = require_admin();
$auth = $ctx['auth'];
$adminUid = (string)$ctx['user']['id'];
$isOwner = !empty($auth['isOwner']);

$reqPath = rtrim((string)(parse_url($_SERVER['REQUEST_URI'] ?? '/admin-user', PHP_URL_PATH) ?: '/admin-user'), '/');
$sectionMap = [
    '/admin-user'          => 'overview',
    '/admin-user/notes'    => 'notes',
    '/admin-user/payments' => 'payments',
    '/admin-user/scans'    => 'scans',
    '/admin-user/nodes'    => 'nodes',
];
$section = $sectionMap[$reqPath] ?? 'overview';

if (is_post()) {
    if (!verify_post_csrf()) {
        set_flash('Security token mismatch.', 'error');
        redirect($reqPath);
    }
    $action = (string)($_POST['action'] ?? '');
    $targetUid = trim((string)($_POST['targetUid'] ?? ''));

    if ($targetUid === '') {
        set_flash('Target UID, @username, or email is required.', 'error');
        redirect($reqPath);
    }

    if ($action === 'user_action') {
        $act = trim((string)($_POST['userAct'] ?? ''));
        $days = max(1, (int)($_POST['days'] ?? 30));
        $r = api_request('POST', '/api/admin/action', [
            'adminUid' => (int)$adminUid,
            'action' => $act,
            'targetUid' => $targetUid,
            'days' => $days,
        ], false, 6);
        $resolvedUid = (string)($r['data']['uid'] ?? $targetUid);
        $errMsg = (string)($r['data']['error'] ?? $r['error'] ?? 'Action failed.');
        set_flash($r['ok'] ? 'Action (' . $act . ') applied to #' . $resolvedUid . '.' : $errMsg, $r['ok'] ? 'success' : 'error');
        redirect($reqPath . '?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'reset_pass') {
        $r = api_request('POST', '/api/admin/user/' . rawurlencode($targetUid) . '/reset-pass', [], false, 6);
        $resolvedUid = (string)($r['data']['uid'] ?? $targetUid);
        $newPass = (string)($r['data']['password'] ?? '');
        $errMsg = (string)($r['data']['error'] ?? $r['error'] ?? 'Failed to reset web password.');
        set_flash($r['ok'] ? 'Temporary Web Pass for #' . $resolvedUid . ': ' . $newPass : $errMsg, $r['ok'] ? 'success' : 'error');
        redirect($reqPath . '?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'revoke_keys') {
        $r = api_request('POST', '/api/admin/user/' . rawurlencode($targetUid) . '/revoke-keys', [], false, 6);
        $resolvedUid = (string)($r['data']['uid'] ?? $targetUid);
        set_flash($r['ok'] ? 'All API keys revoked for #' . $resolvedUid . '.' : (string)($r['data']['error'] ?? $r['error'] ?? 'Revoke failed.'), $r['ok'] ? 'success' : 'error');
        redirect($reqPath . '?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'force_logout') {
        $r = api_request('POST', '/api/admin/user/' . rawurlencode($targetUid) . '/logout-devices', [], false, 6);
        $resolvedUid = (string)($r['data']['uid'] ?? $targetUid);
        $cnt = (int)($r['data']['revoked'] ?? 0);
        set_flash($r['ok'] ? "Signed out {$cnt} active device session(s)." : (string)($r['data']['error'] ?? $r['error'] ?? 'Force logout failed.'), $r['ok'] ? 'success' : 'error');
        redirect($reqPath . '?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'add_note') {
        $text = trim((string)($_POST['text'] ?? ''));
        $resolvedUid = $targetUid;
        if ($text !== '') {
            $r = api_request('POST', '/api/admin/user/' . rawurlencode($targetUid) . '/notes', ['text' => $text], false, 6);
            if (!empty($r['data']['uid'])) $resolvedUid = (string)$r['data']['uid'];
            set_flash($r['ok'] ? 'Admin note added.' : (string)($r['data']['error'] ?? $r['error'] ?? 'Failed to save note.'), $r['ok'] ? 'success' : 'error');
        }
        redirect('/admin-user/notes?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'delete_note') {
        $noteId = trim((string)($_POST['noteId'] ?? ''));
        $resolvedUid = $targetUid;
        if ($noteId !== '') {
            $r = api_request('DELETE', '/api/admin/user/' . rawurlencode($targetUid) . '/notes/' . rawurlencode($noteId), null, false, 6);
            if (!empty($r['data']['uid'])) $resolvedUid = (string)$r['data']['uid'];
            set_flash($r['ok'] ? 'Admin note removed.' : (string)($r['data']['error'] ?? $r['error'] ?? 'Failed to remove note.'), $r['ok'] ? 'success' : 'error');
        }
        redirect('/admin-user/notes?uid=' . rawurlencode($resolvedUid));
    }

    if ($action === 'add_payment') {
        $resolvedUid = $targetUid;
        $r = api_request('POST', '/api/admin/user/' . rawurlencode($targetUid) . '/payment', [
            'amount' => (float)($_POST['amount'] ?? 0),
            'currency' => trim((string)($_POST['currency'] ?? 'USD')),
            'method' => trim((string)($_POST['method'] ?? 'Manual')),
            'note' => trim((string)($_POST['note'] ?? '')),
        ], false, 6);
        if (!empty($r['data']['uid'])) $resolvedUid = (string)$r['data']['uid'];
        set_flash($r['ok'] ? 'Payment recorded cleanly.' : (string)($r['data']['error'] ?? $r['error'] ?? 'Failed to record payment.'), $r['ok'] ? 'success' : 'error');
        redirect('/admin-user/payments?uid=' . rawurlencode($resolvedUid));
    }
}

$usersRes = api_request('GET', '/api/admin/users/' . rawurlencode($adminUid), null, false, 5);
$usersMap = $usersRes['data']['users'] ?? [];

$rawUid = trim((string)($_GET['uid'] ?? $_GET['inspect'] ?? ''));
$inspectData = null;
$notFound = false;
$resolvedUid = '';
if ($rawUid !== '') {
    $ir = api_request('GET', '/api/admin/user/' . rawurlencode($rawUid), null, false, 5);
    if ($ir['ok'] && !empty($ir['data']['user'])) {
        $inspectData = $ir['data'];
        $resolvedUid = (string)$inspectData['user']['id'];
    } else {
        $notFound = true;
        $resolvedUid = $rawUid;
    }
}

$pageTitles = [
    'overview' => 'Inspect User · Overview',
    'notes'    => 'Inspect User · Notes',
    'payments' => 'Inspect User · Payments',
    'scans'    => 'Inspect User · Scan History',
    'nodes'    => 'Inspect User · Nodes & Tickets',
];
render_app_start($pageTitles[$section] ?? 'Inspect User', '/admin', $ctx);
?>

<?php
if ($inspectData) {
    $iu = $inspectData['user'];
    $iuNotes = is_array($iu['notes'] ?? null) ? $iu['notes'] : [];
    $iuPays = is_array($iu['payments'] ?? null) ? $iu['payments'] : [];
    $iuHist = is_array($inspectData['history'] ?? null) ? $inspectData['history'] : [];
    $iuWa = is_array($inspectData['waSessions'] ?? null) ? $inspectData['waSessions'] : [];
    $iuTickets = is_array($inspectData['tickets'] ?? null) ? $inspectData['tickets'] : [];
    $iuDevices = is_array($inspectData['devices'] ?? null) ? $inspectData['devices'] : [];
    $iuAudit = is_array($inspectData['recentAudit'] ?? null) ? $inspectData['recentAudit'] : [];
    $iuRoles = is_array($inspectData['roles'] ?? null) ? $inspectData['roles'] : [];
    $waOnlineCount = count(array_filter($iuWa, static fn($s) => ($s['status'] ?? '') === 'Connected'));
    $iuIsTargetOwner = !empty($iuRoles['isOwner']);
    $roleTag = !empty($iuRoles['isOwner']) ? 'Owner' : (!empty($iuRoles['isAdmin']) ? 'Admin' : (!empty($iuRoles['isVIP']) ? 'VIP' : (!empty($iuRoles['isPro']) ? 'PRO' : 'Free')));
    $roleCls = !empty($iuRoles['isOwner']) || !empty($iuRoles['isAdmin']) ? 'badge-danger' : (!empty($iuRoles['isVIP']) ? 'badge-warning' : (!empty($iuRoles['isPro']) ? 'badge-success' : ''));
    $qUid = rawurlencode($resolvedUid);
}
?>

<div class="card" style="margin-bottom: 20px;">
  <div class="crm-hero">
    <div class="crm-hero-id">
      <div style="margin-bottom: 8px;">
        <a href="/admin" class="btn btn-ghost btn-sm">&larr; Admin Console</a>
      </div>
      <?php if ($inspectData): ?>
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <h2 class="card-title" style="font-size: 18px; margin: 0;"><?= e($iu['name'] ?: $iu['username']) ?></h2>
          <span class="mono muted">@<?= e($iu['username'] ?? '') ?></span>
          <button type="button" class="badge mono" style="cursor: pointer;" onclick="window.copyText('<?= e($resolvedUid) ?>')" title="Copy UID">#<?= e($resolvedUid) ?> <?= icon('copy') ?></button>
          <span class="badge <?= e($roleCls) ?>"><?= e($roleTag) ?></span>
          <?php if (!empty($iu['banned'])): ?><span class="badge badge-danger">Banned</span><?php endif; ?>
        </div>
      <?php else: ?>
        <h2 class="card-title" style="font-size: 18px; margin: 0;">User Inspector</h2>
        <p class="card-subtitle">Look up any account by 8-digit UID, @username, name, or email</p>
      <?php endif; ?>
    </div>

    <div class="crm-hero-search">
      <div class="crm-search-wrap" style="margin-bottom: 0;">
        <form method="GET" action="<?= e($reqPath) ?>" class="inline-form">
          <input type="text" id="inspect-search-input" name="uid" class="input mono inline-stretch" value="<?= e($resolvedUid) ?>" placeholder="Switch user (UID, @user, email)..." autocomplete="off">
          <button type="submit" class="btn btn-primary btn-sm">Open</button>
        </form>
        <div id="inspect-suggest" class="crm-suggest hidden" role="listbox" aria-label="Matching users"></div>
      </div>
    </div>
  </div>

  <?php if ($inspectData): ?>
    <div class="crm-tabs" role="navigation" aria-label="Inspector sections">
      <a href="/admin-user?uid=<?= e($qUid) ?>" class="crm-tab <?= $section === 'overview' ? 'active' : '' ?>">Overview</a>
      <a href="/admin-user/notes?uid=<?= e($qUid) ?>" class="crm-tab <?= $section === 'notes' ? 'active' : '' ?>">Notes (<?= count($iuNotes) ?>)</a>
      <a href="/admin-user/payments?uid=<?= e($qUid) ?>" class="crm-tab <?= $section === 'payments' ? 'active' : '' ?>">Payments (<?= count($iuPays) ?>)</a>
      <a href="/admin-user/scans?uid=<?= e($qUid) ?>" class="crm-tab <?= $section === 'scans' ? 'active' : '' ?>">Scan History (<?= count($iuHist) ?>)</a>
      <a href="/admin-user/nodes?uid=<?= e($qUid) ?>" class="crm-tab <?= $section === 'nodes' ? 'active' : '' ?>">Nodes &amp; Tickets (<?= count($iuWa) + count($iuTickets) ?>)</a>
    </div>
  <?php endif; ?>
</div>

<?php if ($notFound): ?>
  <div class="card">
    <div class="empty-state">No user found matching <span class="mono"><?= e($resolvedUid) ?></span>. Try an 8-digit UID, @username, or email.</div>
  </div>
<?php elseif (!$inspectData): ?>
  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Select User to Inspect</h2>
        <p class="card-subtitle">Pick any account below to open dedicated Overview, Notes, Payments, Scan History, and Nodes pages</p>
      </div>
    </div>
    <div class="table-wrap" style="max-height: 360px; overflow-y: auto;">
      <table class="data-table">
        <thead>
          <tr><th>ID</th><th>Username</th><th>Name</th><th class="hide-sm">Email</th><th class="num-col">Open</th></tr>
        </thead>
        <tbody>
          <?php foreach ($usersMap as $uk => $uRow): ?>
            <tr>
              <td class="mono">#<?= e((string)$uk) ?></td>
              <td class="mono">@<?= e((string)($uRow['username'] ?? '')) ?></td>
              <td><?= e((string)($uRow['name'] ?? '—')) ?></td>
              <td class="small muted hide-sm"><?= e(!empty($uRow['email']) ? (string)$uRow['email'] : '—') ?></td>
              <td class="num-col"><a href="<?= e($reqPath . '?uid=' . rawurlencode((string)$uk)) ?>" class="btn btn-secondary btn-sm">Inspect</a></td>
            </tr>
          <?php endforeach; ?>
        </tbody>
      </table>
    </div>
  </div>
<?php elseif ($section === 'overview'): ?>
  <!-- Dedicated Page 1: Spacious Overview + Profile + Role Actions -->
  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Account Plan</div>
      <div class="stat-value" style="font-size: 18px;"><?= e(fmt_expiry($iu)) ?></div>
      <div class="stat-meta"><?= e($roleTag) ?> tier</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Checks Run</div>
      <div class="stat-value mono"><?= number_format((int)($iu['count'] ?? 0)) ?></div>
      <div class="stat-meta"><?= count($iu['savedLists'] ?? []) ?> saved lists</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">WhatsApp Nodes</div>
      <div class="stat-value mono"><?= $waOnlineCount ?> / <?= count($iuWa) ?></div>
      <div class="stat-meta">Connected sockets</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Tickets &amp; Sessions</div>
      <div class="stat-value mono"><?= count($iuTickets) ?> / <?= count($iuDevices) ?></div>
      <div class="stat-meta">Tickets / Active web</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Account Profile &amp; Security</h2>
          <p class="card-subtitle">Identity metadata, API access, and security actions</p>
        </div>
      </div>

      <div class="crm-kv-list">
        <div class="crm-kv-row">
          <span class="crm-kv-key">Email Address</span>
          <span class="crm-kv-val"><?= e(!empty($iu['email']) ? (string)$iu['email'] : 'Not linked') ?></span>
        </div>
        <div class="crm-kv-row">
          <span class="crm-kv-key">Joined Date</span>
          <span class="crm-kv-val"><?= !empty($iu['joinedAt']) ? time_local($iu['joinedAt'], 'date') : '—' ?></span>
        </div>
        <?php if (!empty($iu['legacyUid'])): ?>
        <div class="crm-kv-row">
          <span class="crm-kv-key">Previous UID</span>
          <span class="crm-kv-val mono">#<?= e((string)$iu['legacyUid']) ?></span>
        </div>
        <?php endif; ?>
        <div class="crm-kv-row">
          <span class="crm-kv-key">API Keys</span>
          <span class="crm-kv-val mono"><?= !empty($iu['apiKeyPresent']) ? 'Primary Active' : 'No Primary' ?><?= !empty($iu['apiKeysCount']) ? ' · ' . (int)$iu['apiKeysCount'] . ' secondary' : '' ?></span>
        </div>
        <div class="crm-kv-row">
          <span class="crm-kv-key">Webhook URL</span>
          <span class="crm-kv-val"><?= !empty($iu['webhookConfigured']) ? 'Configured' . (!empty($iu['webhookHost']) ? ' · ' . e((string)$iu['webhookHost']) : '') : 'Not configured' ?></span>
        </div>
      </div>

      <div class="crm-sec-actions">
        <form method="POST" action="<?= e($reqPath) ?>">
          <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
          <input type="hidden" name="action" value="reset_pass">
          <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
          <button type="submit" class="btn btn-secondary btn-sm">Reset Web Pass</button>
        </form>
        <form method="POST" action="<?= e($reqPath) ?>">
          <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
          <input type="hidden" name="action" value="revoke_keys">
          <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
          <button type="submit" class="btn btn-ghost btn-sm">Revoke API Keys</button>
        </form>
        <form method="POST" action="<?= e($reqPath) ?>">
          <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
          <input type="hidden" name="action" value="force_logout">
          <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
          <button type="submit" class="btn btn-ghost btn-sm">Force Logout</button>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Role, Plan &amp; Account Actions</h2>
          <p class="card-subtitle">Manage subscription days, ban state, or staff privileges</p>
        </div>
      </div>
      <form method="POST" action="<?= e($reqPath) ?>">
        <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
        <input type="hidden" name="action" value="user_action">
        <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
        <div class="form-group">
          <label class="form-label" for="u-days">Subscription Duration (Days)</label>
          <input id="u-days" name="days" type="number" class="input mono" value="30" min="1">
        </div>
        <div class="action-grid">
          <button type="submit" name="userAct" value="add_sub" class="btn btn-primary btn-sm">Grant PRO</button>
          <button type="submit" name="userAct" value="add_vip" class="btn btn-amber btn-sm">Grant VIP</button>
          <button type="submit" name="userAct" value="rem_sub" class="btn btn-ghost btn-sm">Revoke PRO</button>
          <button type="submit" name="userAct" value="rem_vip" class="btn btn-ghost btn-sm">Revoke VIP</button>
          <?php if (!$iuIsTargetOwner): ?>
            <button type="submit" name="userAct" value="ban" class="btn btn-danger btn-sm">Ban User</button>
            <button type="submit" name="userAct" value="unban" class="btn btn-secondary btn-sm">Unban User</button>
          <?php endif; ?>
          <button type="submit" name="userAct" value="add_adm" class="btn btn-ghost btn-sm">Make Admin</button>
          <button type="submit" name="userAct" value="rem_adm" class="btn btn-ghost btn-sm">Remove Admin</button>
          <?php if ($isOwner): ?>
            <button type="submit" name="userAct" value="add_own" class="btn btn-amber btn-sm">Make Owner</button>
            <button type="submit" name="userAct" value="rem_own" class="btn btn-danger btn-sm">Remove Owner</button>
          <?php endif; ?>
        </div>
      </form>
    </div>
  </div>
<?php elseif ($section === 'notes'): ?>
  <!-- Dedicated Page 2: Admin Notes -->
  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Internal Admin Notes (<?= count($iuNotes) ?>)</h2>
        <p class="card-subtitle">Private staff notes attached to @<?= e((string)($iu['username'] ?? '')) ?> (#<?= e($resolvedUid) ?>)</p>
      </div>
    </div>
    <form method="POST" action="<?= e($reqPath) ?>" class="inline-form" style="margin-bottom: 16px;">
      <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
      <input type="hidden" name="action" value="add_note">
      <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
      <input type="text" name="text" class="input inline-stretch" placeholder="Write internal admin note..." required>
      <button type="submit" class="btn btn-primary btn-sm">Add Note</button>
    </form>
    <?php if (empty($iuNotes)): ?>
      <div class="empty-state">No internal notes recorded for this user yet.</div>
    <?php else: ?>
      <div style="display: grid; gap: 8px;">
        <?php foreach ($iuNotes as $note): ?>
          <div class="crm-item-row" style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;">
            <div style="min-width: 0;">
              <div><?= e($note['text'] ?? '') ?></div>
              <div class="muted" style="font-size: 11.5px; margin-top: 3px;">By #<?= e((string)($note['admin'] ?? '')) ?> &middot; <?= time_local($note['ts'] ?? null, 'datetime') ?></div>
            </div>
            <form method="POST" action="<?= e($reqPath) ?>">
              <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
              <input type="hidden" name="action" value="delete_note">
              <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
              <input type="hidden" name="noteId" value="<?= e((string)($note['id'] ?? '')) ?>">
              <button type="submit" class="btn btn-ghost btn-sm" aria-label="Delete note"><?= icon('trash') ?></button>
            </form>
          </div>
        <?php endforeach; ?>
      </div>
    <?php endif; ?>
  </div>
<?php elseif ($section === 'payments'): ?>
  <!-- Dedicated Page 3: Payments & Billing -->
  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Payments &amp; Billing Log (<?= count($iuPays) ?>)</h2>
        <p class="card-subtitle">Manual billing records for @<?= e((string)($iu['username'] ?? '')) ?> (#<?= e($resolvedUid) ?>)</p>
      </div>
    </div>
    <form method="POST" action="<?= e($reqPath) ?>" style="margin-bottom: 18px; padding-bottom: 16px; border-bottom: 1px solid var(--border);">
      <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
      <input type="hidden" name="action" value="add_payment">
      <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
      <div class="crm-pay-grid">
        <input type="number" step="0.01" min="0" name="amount" class="input mono" placeholder="Amount (e.g. 15)" required>
        <input type="text" name="currency" class="input mono" value="USD" maxlength="8" required>
        <select name="method" class="select">
          <option value="UPI">UPI</option>
          <option value="Crypto">Crypto / USDT</option>
          <option value="PayPal">PayPal</option>
          <option value="Card">Card</option>
          <option value="Manual" selected>Manual</option>
        </select>
      </div>
      <div class="inline-form">
        <input type="text" name="note" class="input inline-stretch" placeholder="Transaction reference or note...">
        <button type="submit" class="btn btn-primary btn-sm">Record Payment</button>
      </div>
    </form>
    <?php if (empty($iuPays)): ?>
      <div class="empty-state">No payments logged for this user yet.</div>
    <?php else: ?>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Amount</th><th>Method</th><th>Reference</th><th>Recorded By</th><th>Date</th></tr></thead>
          <tbody>
            <?php foreach ($iuPays as $pay): ?>
              <tr>
                <td class="mono"><strong><?= e((string)($pay['currency'] ?? 'USD')) ?> <?= e((string)($pay['amount'] ?? 0)) ?></strong></td>
                <td><span class="badge"><?= e((string)($pay['method'] ?? 'Manual')) ?></span></td>
                <td class="small"><?= e(!empty($pay['note']) ? (string)$pay['note'] : '—') ?></td>
                <td class="mono small muted">#<?= e((string)($pay['admin'] ?? '')) ?></td>
                <td class="small muted"><?= time_local($pay['ts'] ?? null, 'datetime') ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>
<?php elseif ($section === 'scans'): ?>
  <!-- Dedicated Page 4: Scan History & Saved Lists -->
  <div class="card" style="margin-bottom: 18px;">
    <div class="card-header">
      <div>
        <h2 class="card-title">Scan History (<?= count($iuHist) ?>)</h2>
        <p class="card-subtitle">Recent verification batches for @<?= e((string)($iu['username'] ?? '')) ?> (#<?= e($resolvedUid) ?>)</p>
      </div>
    </div>
    <?php if (empty($iuHist)): ?>
      <div class="empty-state">No scan history recorded for this user.</div>
    <?php else: ?>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Numbers</th><th>Registered</th><th>Unregistered</th><th>Timestamp</th></tr></thead>
          <tbody>
            <?php foreach ($iuHist as $h): ?>
              <tr>
                <td class="mono"><strong><?= (int)($h['total'] ?? count($h['numbers'] ?? [])) ?></strong></td>
                <td class="mono"><span class="badge badge-success"><?= (int)($h['registered'] ?? $h['reg'] ?? 0) ?></span></td>
                <td class="mono"><span class="badge"><?= (int)($h['unregistered'] ?? $h['unreg'] ?? 0) ?></span></td>
                <td class="small muted"><?= !empty($h['ts']) ? time_local((string)$h['ts'], 'datetime') : e((string)($h['date'] ?? '—')) ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>

  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Saved Lists (<?= count($iu['savedLists'] ?? []) ?>)</h2>
        <p class="card-subtitle">Uploaded number lists saved by this user</p>
      </div>
    </div>
    <?php if (empty($iu['savedLists'])): ?>
      <div class="empty-state">No saved lists.</div>
    <?php else: ?>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Name</th><th>Count</th><th>Created</th></tr></thead>
          <tbody>
            <?php foreach ($iu['savedLists'] as $sl): ?>
              <tr>
                <td><strong><?= e((string)($sl['name'] ?? 'List')) ?></strong></td>
                <td class="mono"><?= count($sl['numbers'] ?? []) ?></td>
                <td class="small muted"><?= time_local($sl['createdAt'] ?? null, 'datetime') ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>
<?php elseif ($section === 'nodes'): ?>
  <!-- Dedicated Page 5: WA Nodes, Active Web Devices, Support Tickets & Audit -->
  <div class="grid-2">
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Linked WA Nodes (<?= count($iuWa) ?>)</h2>
          <p class="card-subtitle">WhatsApp sockets owned by #<?= e($resolvedUid) ?></p>
        </div>
      </div>
      <?php if (empty($iuWa)): ?>
        <div class="empty-state">No WhatsApp nodes linked.</div>
      <?php else: ?>
        <div style="display: grid; gap: 8px;">
          <?php foreach ($iuWa as $ws): ?>
            <div class="crm-item-row" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
              <div>
                <div class="mono"><strong><?= e((string)($ws['sid'] ?? 'node')) ?></strong></div>
                <div class="small muted">Type: <?= e(strtoupper((string)($ws['type'] ?? 'private'))) ?><?php if (!empty($ws['connectedAt'])): ?> &middot; Connected <?= time_local(gmdate('c', (int)round(((float)$ws['connectedAt']) / 1000)), 'short') ?><?php endif; ?></div>
              </div>
              <span class="badge <?= ($ws['status'] ?? '') === 'Connected' ? 'badge-success' : 'badge-warning' ?>"><?= e((string)($ws['status'] ?? 'Offline')) ?></span>
            </div>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <div style="margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border);">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px;">
          <h3 class="card-title" style="font-size: 14px;">Active Web Devices (<?= count($iuDevices) ?>)</h3>
          <form method="POST" action="<?= e($reqPath) ?>">
            <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
            <input type="hidden" name="action" value="force_logout">
            <input type="hidden" name="targetUid" value="<?= e($resolvedUid) ?>">
            <button type="submit" class="btn btn-ghost btn-sm">Force Logout All</button>
          </form>
        </div>
        <?php if (empty($iuDevices)): ?>
          <div class="small muted">No active web device tokens recorded.</div>
        <?php else: ?>
          <div style="display: grid; gap: 6px;">
            <?php foreach ($iuDevices as $dv): ?>
              <div class="crm-item-row">
                <div class="mono"><strong><?= e((string)($dv['ip'] ?? 'Unknown IP')) ?></strong></div>
                <div class="small muted"><?= e(substr((string)($dv['ua'] ?? ''), 0, 72)) ?> &middot; <?= !empty($dv['lastLogin']) ? time_local((string)$dv['lastLogin'], 'short') : '—' ?></div>
              </div>
            <?php endforeach; ?>
          </div>
        <?php endif; ?>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Support Tickets (<?= count($iuTickets) ?>)</h2>
          <p class="card-subtitle">Tickets opened by this user</p>
        </div>
      </div>
      <?php if (empty($iuTickets)): ?>
        <div class="empty-state">No support tickets from this user.</div>
      <?php else: ?>
        <div style="display: grid; gap: 8px;">
          <?php foreach ($iuTickets as $tk): ?>
            <div class="crm-item-row" style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
              <div>
                <a href="/admin-tickets?id=<?= e(rawurlencode((string)$tk['id'])) ?>" class="mono"><strong><?= e((string)$tk['id']) ?></strong></a>
                <div class="small"><?= e((string)($tk['subject'] ?? '')) ?></div>
                <div class="small muted"><?= time_local($tk['updatedAt'] ?? $tk['createdAt'] ?? null, 'short') ?></div>
              </div>
              <span class="badge <?= ($tk['status'] ?? '') === 'closed' ? '' : (($tk['status'] ?? '') === 'answered' ? 'badge-success' : 'badge-warning') ?>"><?= e(ucfirst((string)($tk['status'] ?? 'open'))) ?></span>
            </div>
          <?php endforeach; ?>
        </div>
      <?php endif; ?>

      <div style="margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border);">
        <h3 class="card-title" style="font-size: 14px; margin-bottom: 10px;">Recent Activity Audit</h3>
        <?php if (empty($iuAudit)): ?>
          <div class="small muted">No recent audit logs for this account.</div>
        <?php else: ?>
          <div style="display: grid; gap: 6px;">
            <?php foreach ($iuAudit as $au): ?>
              <div class="crm-item-row" style="display: flex; justify-content: space-between; gap: 8px;">
                <span class="mono small"><strong><?= e((string)($au['action'] ?? '')) ?></strong></span>
                <span class="small muted"><?= time_local($au['ts'] ?? null, 'short') ?></span>
              </div>
            <?php endforeach; ?>
          </div>
        <?php endif; ?>
      </div>
    </div>
  </div>
<?php endif; ?>

<script>
const ADMIN_USERS_INDEX = <?= json_encode(array_map(static fn($u) => [
    'id' => $u['id'] ?? null,
    'name' => $u['name'] ?? '',
    'username' => $u['username'] ?? '',
    'email' => $u['email'] ?? '',
], $usersMap), JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES) ?>;

(function () {
  const inp = document.getElementById('inspect-search-input');
  const box = document.getElementById('inspect-suggest');
  if (!inp || !box) return;
  const rows = Object.values(ADMIN_USERS_INDEX || {});
  const curPath = <?= json_encode($reqPath, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP) ?>;

  function hideBox() { box.classList.add('hidden'); }
  function renderSuggest(q) {
    const clean = (q || '').trim().replace(/^[#@]+/, '').toLowerCase();
    if (!clean) { hideBox(); return; }
    const hits = rows.filter(function (u) {
      return String(u.id || '').includes(clean)
        || String(u.username || '').toLowerCase().includes(clean)
        || String(u.name || '').toLowerCase().includes(clean)
        || String(u.email || '').toLowerCase().includes(clean);
    }).slice(0, 8);
    if (!hits.length) { hideBox(); return; }
    box.textContent = '';
    hits.forEach(function (u) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'crm-suggest-item';
      const left = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = u.name || u.username || ('#' + u.id);
      left.appendChild(strong);
      left.appendChild(document.createTextNode(' @' + (u.username || '')));
      if (u.email) {
        const em = document.createElement('span');
        em.className = 'muted';
        em.textContent = ' · ' + u.email;
        left.appendChild(em);
      }
      const right = document.createElement('span');
      right.className = 'mono muted';
      right.textContent = '#' + u.id;
      btn.appendChild(left);
      btn.appendChild(right);
      btn.addEventListener('click', function () {
        window.location.href = curPath + '?uid=' + encodeURIComponent(String(u.id));
      });
      box.appendChild(btn);
    });
    box.classList.remove('hidden');
  }

  inp.addEventListener('input', function () { renderSuggest(inp.value); });
  inp.addEventListener('focus', function () { renderSuggest(inp.value); });
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.crm-search-wrap')) hideBox();
  });
})();
</script>
<?php
render_app_end($ctx);
