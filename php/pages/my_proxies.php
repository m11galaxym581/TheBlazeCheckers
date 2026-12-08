<?php
declare(strict_types=1);

$ctx = require_login();

if (is_post()) {
    if (!verify_post_csrf()) {
        set_flash('Security token mismatch.', 'error');
        redirect('/my-proxies');
    }
    $action = (string)($_POST['action'] ?? '');
    if ($action === 'add') {
        $url = trim((string)($_POST['proxy_url'] ?? ''));
        $label = trim((string)($_POST['label'] ?? ''));
        if ($url === '') {
            set_flash('Proxy URL is required.', 'error');
        } else {
            $r = api_request('POST', '/api/user/proxies', ['url' => $url, 'label' => $label], false, 8);
            set_flash($r['ok'] ? 'Private proxy added. Reconnect a WhatsApp node to apply it.' : (string)($r['error'] ?: 'Failed to add proxy.'), $r['ok'] ? 'success' : 'error');
        }
    } elseif ($action === 'delete') {
        $id = trim((string)($_POST['proxy_id'] ?? ''));
        $r = api_request('DELETE', '/api/user/proxies/' . rawurlencode($id), null, false, 8);
        set_flash($r['ok'] ? 'Private proxy removed.' : (string)($r['error'] ?: 'Failed to remove proxy.'), $r['ok'] ? 'success' : 'error');
    }
    redirect('/my-proxies');
}

$res = api_request('GET', '/api/user/proxies', null, false, 5);
$pool = $res['data'] ?? [];
$enabled = !empty($pool['enabled']);
$limit = (int)($pool['limit'] ?? 0);
$used = (int)($pool['used'] ?? 0);
$proxies = is_array($pool['proxies'] ?? null) ? $pool['proxies'] : [];
$assignments = is_array($pool['assignments'] ?? null) ? $pool['assignments'] : [];

render_app_start('My WhatsApp Proxies', '/my-proxies', $ctx);
?>
<div class="grid-2" style="align-items: start;">
  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Add Private Proxy</h2>
        <p class="card-subtitle">Only your WhatsApp nodes can use these proxies.</p>
      </div>
      <span class="badge <?= $enabled ? 'badge-success' : '' ?>"><?= $enabled ? 'Pool Enabled' : 'Admin Disabled' ?></span>
    </div>

    <?php if (!$enabled): ?>
      <div class="alert alert-warning">The administrator has temporarily disabled user proxy routing. You can keep existing proxies, but nodes will connect directly until it is enabled.</div>
    <?php endif; ?>

    <form method="POST" action="/my-proxies">
      <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
      <input type="hidden" name="action" value="add">
      <div class="form-group">
        <label class="form-label" for="proxy-label">Label <span class="muted">(optional)</span></label>
        <input id="proxy-label" name="label" class="input" maxlength="60" placeholder="e.g. India Residential 1" autocomplete="off">
      </div>
      <div class="form-group">
        <label class="form-label" for="proxy-url">Proxy URL</label>
        <input id="proxy-url" name="proxy_url" class="input mono" maxlength="2048" placeholder="http://user:pass@host:port" autocomplete="off" required>
        <p class="small muted" style="margin: 8px 0 0;">HTTP, HTTPS, SOCKS4 and SOCKS5 are supported. Credentials are encrypted before storage and never returned to the browser.</p>
      </div>
      <button type="submit" class="btn btn-primary btn-block" <?= (!$enabled || $used >= $limit) ? 'disabled' : '' ?>>
        <?= icon('globe') ?> Add Private Proxy
      </button>
      <p class="small muted" style="margin: 10px 0 0;">Usage: <span class="mono"><?= $used ?> / <?= $limit ?></span> proxies. New or reconnected nodes pick up the assigned proxy automatically.</p>
    </form>
  </div>

  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Your Proxy Pool</h2>
        <p class="card-subtitle">Strict account isolation &middot; <?= count($assignments) ?> node assignment(s)</p>
      </div>
      <a href="/my-proxies" class="btn btn-ghost btn-sm"><?= icon('refresh') ?> Refresh</a>
    </div>

    <?php if (empty($proxies)): ?>
      <div class="empty-state">No private proxies added yet. Add one on the left, then reconnect a WhatsApp node.</div>
    <?php else: ?>
      <div style="display: grid; gap: 10px;">
        <?php foreach ($proxies as $p):
          $h = $p['health'] ?? [];
          $cooling = (int)($h['cooldownUntil'] ?? 0) > (int)round(microtime(true) * 1000);
        ?>
          <div style="padding: 14px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2);">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap;">
              <div>
                <strong><?= e($p['label'] ?? 'Proxy') ?></strong>
                <div class="mono small muted" style="margin-top: 4px; word-break: break-all;"><?= e($p['masked'] ?? '') ?></div>
              </div>
              <div class="inline-form">
                <span class="badge"><?= e(strtoupper((string)($p['protocol'] ?? ''))) ?></span>
                <?php if ($cooling): ?><span class="badge badge-danger">Cooldown</span><?php endif; ?>
                <form method="POST" action="/my-proxies" style="margin: 0;" onsubmit="return confirm('Remove this private proxy? Reconnect affected nodes to stop using it.');">
                  <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
                  <input type="hidden" name="action" value="delete">
                  <input type="hidden" name="proxy_id" value="<?= e($p['id'] ?? '') ?>">
                  <button type="submit" class="btn btn-danger btn-sm"><?= icon('trash') ?> Remove</button>
                </form>
              </div>
            </div>
            <div class="small muted" style="margin-top: 10px;">
              Assigned nodes: <span class="mono"><?= (int)($p['assigned'] ?? 0) ?></span>
              &middot; Success: <span class="mono"><?= (int)($h['success'] ?? 0) ?></span>
              &middot; Fail: <span class="mono"><?= (int)($h['fail'] ?? 0) ?></span>
              &middot; Avg latency: <span class="mono"><?= (int)($h['avgLatency'] ?? 0) ?> ms</span>
            </div>
            <?php if (!empty($h['lastError'])): ?>
              <div class="small" style="margin-top: 6px; color: var(--danger);">Last error: <?= e($h['lastError']) ?></div>
            <?php endif; ?>
          </div>
        <?php endforeach; ?>
      </div>
    <?php endif; ?>
  </div>
</div>

<div class="card" style="margin-top: 18px;">
  <div class="card-header">
    <div>
      <h2 class="card-title">How private proxy routing works</h2>
      <p class="card-subtitle">No shared-pool fallback and no cross-user proxy visibility.</p>
    </div>
  </div>
  <div class="small muted" style="line-height: 1.8;">
    &bull; A node only receives a proxy from its owner's pool.<br>
    &bull; Assignments are sticky per node and balanced across your available proxies.<br>
    &bull; If your pool is empty or disabled, the node connects directly.<br>
    &bull; After adding, removing or changing a proxy, reconnect the node from <a href="/sessions" class="link-btn">WhatsApp Nodes</a>.<br>
    &bull; Use trusted residential/mobile proxy providers for best WhatsApp reliability.
  </div>
</div>
<?php
render_app_end($ctx);
