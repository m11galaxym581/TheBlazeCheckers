<?php
declare(strict_types=1);

$ctx = require_admin();
$isOwner = !empty($ctx['auth']['isOwner']);

if (is_post()) {
    if (!verify_post_csrf()) {
        set_flash('Security token mismatch.', 'error');
        redirect('/proxies');
    }
    $action = (string)($_POST['action'] ?? '');
    if ($action === 'reload') {
        $r = api_request('POST', '/api/admin/proxies/reload', [], false, 6);
        set_flash($r['ok'] ? 'Proxy pool reloaded from disk.' : 'Proxy reload failed.', $r['ok'] ? 'success' : 'error');
    }
    if ($action === 'toggle' && $isOwner) {
        $enabled = ($_POST['enabled'] ?? '') === '1';
        $r = api_request('POST', '/api/admin/proxies/toggle', ['enabled' => $enabled], false, 6);
        set_flash($r['ok'] ? ('Legacy file pool ' . ($enabled ? 'enabled.' : 'disabled.')) : 'Owner permission required.', $r['ok'] ? 'success' : 'error');
    }
    if ($action === 'user_proxy_settings' && $isOwner) {
        $r = api_request('POST', '/api/admin/user-proxy-settings', [
            'enabled' => ($_POST['user_pool_enabled'] ?? '') === '1',
            'limit' => (int)($_POST['user_proxy_limit'] ?? 3),
        ], false, 6);
        set_flash($r['ok'] ? 'User proxy settings saved.' : (string)($r['error'] ?: 'Failed to save user proxy settings.'), $r['ok'] ? 'success' : 'error');
    }
    redirect('/proxies');
}

$userPoolRes = api_request('GET', '/api/admin/user-proxy-settings', null, false, 4);
$userPool = $userPoolRes['data'] ?? [];
$res = api_request('GET', '/api/admin/proxies', null, false, 4);
$enabled = !empty($res['data']['enabled']);
$total = (int)($res['data']['total'] ?? 0);
$file = (string)($res['data']['file'] ?? '');
$proxies = $res['data']['proxies'] ?? [];

render_app_start('Proxy Management', '/proxies', $ctx);
?>
<div class="card" style="margin-bottom: 18px;">
  <div class="card-header">
    <div>
      <h2 class="card-title">Private User Proxy Pool</h2>
      <p class="card-subtitle">Each user manages their own encrypted proxies. Proxy URLs and health details are never exposed to other users or administrators.</p>
    </div>
    <span class="badge <?= !empty($userPool['enabled']) ? 'badge-success' : '' ?>"><?= !empty($userPool['enabled']) ? 'User Pool Enabled' : 'User Pool Disabled' ?></span>
  </div>
  <div class="stats-grid" style="margin-bottom: 16px;">
    <div class="stat-card"><div class="stat-label">Users With Proxies</div><div class="stat-value mono"><?= (int)($userPool['usersWithProxies'] ?? 0) ?></div></div>
    <div class="stat-card"><div class="stat-label">Private Proxies</div><div class="stat-value mono"><?= (int)($userPool['total'] ?? 0) ?></div></div>
    <div class="stat-card"><div class="stat-label">Node Assignments</div><div class="stat-value mono"><?= (int)($userPool['assignments'] ?? 0) ?></div></div>
    <div class="stat-card"><div class="stat-label">Per-user Limit</div><div class="stat-value mono"><?= (int)($userPool['limit'] ?? 3) ?></div></div>
  </div>
  <?php if ($isOwner): ?>
    <form method="POST" action="/proxies" class="inline-form" style="flex-wrap: wrap; gap: 10px;">
      <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
      <input type="hidden" name="action" value="user_proxy_settings">
      <label class="small muted" for="user_proxy_limit">Per-user limit (1-100)</label>
      <input id="user_proxy_limit" name="user_proxy_limit" type="number" min="1" max="100" value="<?= (int)($userPool['limit'] ?? 3) ?>" class="input" style="width: 110px;">
      <label class="small muted"><input type="checkbox" name="user_pool_enabled" value="1" <?= !empty($userPool['enabled']) ? 'checked' : '' ?>> Enable user proxy routing</label>
      <button type="submit" class="btn btn-primary btn-sm">Save User Pool Settings</button>
    </form>
  <?php endif; ?>
</div>

<div class="card">
  <div class="card-header">
      <div>
        <h2 class="card-title">Legacy Admin File Pool</h2>
        <p class="card-subtitle">Diagnostics only &middot; loaded from <span class="mono"><?= e($file ?: 'proxies.txt') ?></span> &middot; <?= $total ?> proxies. User nodes never fall back to this shared pool.</p>
      </div>
    <div class="inline-form">
      <span class="badge <?= $enabled ? 'badge-success' : '' ?>"><?= $enabled ? 'Pool Enabled' : 'Pool Disabled' ?></span>
      <form method="POST" action="/proxies" style="margin: 0;">
        <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
        <input type="hidden" name="action" value="reload">
        <button type="submit" class="btn btn-secondary btn-sm">Reload File</button>
      </form>
      <?php if ($isOwner): ?>
        <form method="POST" action="/proxies" style="margin: 0;">
          <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
          <input type="hidden" name="action" value="toggle">
          <input type="hidden" name="enabled" value="<?= $enabled ? '0' : '1' ?>">
          <button type="submit" class="btn <?= $enabled ? 'btn-danger' : 'btn-primary' ?> btn-sm">
            <?= $enabled ? 'Disable Pool' : 'Enable Pool' ?>
          </button>
        </form>
      <?php endif; ?>
    </div>
  </div>

  <?php if (empty($proxies)): ?>
    <div class="empty-state">
      No proxies loaded. Add proxy lines (e.g. <span class="mono">http://user:pass@host:port</span>) to <span class="mono">proxies.txt</span> and reload.
    </div>
  <?php else: ?>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Proxy ID</th>
            <th>Masked Endpoint</th>
            <th class="num-col">Assigned</th>
            <th class="num-col">Success</th>
            <th class="num-col">Fail</th>
            <th class="num-col">Avg Latency</th>
            <th>Last Error</th>
          </tr>
        </thead>
        <tbody>
          <?php foreach ($proxies as $p):
            $h = $p['health'] ?? [];
          ?>
            <tr>
              <td class="mono small"><?= e($p['id'] ?? '') ?></td>
              <td class="mono small"><?= e($p['masked'] ?? '') ?></td>
              <td class="num-col mono"><?= (int)($p['assigned'] ?? 0) ?></td>
              <td class="num-col mono" style="color: var(--accent-fg);"><?= (int)($h['success'] ?? 0) ?></td>
              <td class="num-col mono" style="color: var(--danger);"><?= (int)($h['fail'] ?? 0) ?></td>
              <td class="num-col mono"><?= (int)($h['avgLatency'] ?? 0) ?> ms</td>
              <td class="small muted"><?= e($h['lastError'] ?? '—') ?></td>
            </tr>
          <?php endforeach; ?>
        </tbody>
      </table>
    </div>
  <?php endif; ?>
</div>
<?php
render_app_end($ctx);
