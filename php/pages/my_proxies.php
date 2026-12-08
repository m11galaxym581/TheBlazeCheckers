<?php
declare(strict_types=1);

set_time_limit(55);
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
            $r = api_request('POST', '/api/user/proxies', ['url' => $url, 'label' => $label], false, 18);
            set_flash($r['ok'] ? 'Proxy test passed and private proxy added. Reconnect a WhatsApp node to apply it.' : (string)($r['error'] ?: 'Failed to add proxy.'), $r['ok'] ? 'success' : 'error');
        }
    } elseif ($action === 'bulk') {
        $text = trim((string)($_POST['proxy_urls'] ?? ''));
        $upload = $_FILES['proxy_file'] ?? null;
        if (is_array($upload) && (int)($upload['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            if (!is_uploaded_file((string)($upload['tmp_name'] ?? ''))) {
                set_flash('Uploaded proxy file could not be read.', 'error');
                redirect('/my-proxies');
            }
            if ((int)($upload['size'] ?? 0) > 1048576) {
                set_flash('Proxy file must be 1 MB or smaller.', 'error');
                redirect('/my-proxies');
            }
            $fileText = file_get_contents((string)$upload['tmp_name']);
            $text = is_string($fileText) ? trim($fileText) : '';
        } elseif (is_array($upload) && (int)($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            set_flash('Proxy file upload failed. Please try again.', 'error');
            redirect('/my-proxies');
        }

        $items = [];
        if (preg_match('/^\s*[\[{]/', $text)) {
            $decoded = json_decode($text, true);
            if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
                set_flash('Invalid JSON proxy file.', 'error');
                redirect('/my-proxies');
            }
            if (isset($decoded['proxies']) && is_array($decoded['proxies'])) {
                $items = $decoded['proxies'];
            } elseif (array_is_list($decoded)) {
                $items = $decoded;
            } else {
                $items = [$decoded];
            }
        } else {
            $lines = preg_split('/\r\n|\r|\n/', $text) ?: [];
            $items = array_map('trim', $lines);
        }
        $items = array_values(array_filter($items, static function ($item) {
            if (is_array($item)) return true;
            if (!is_string($item)) return false;
            $line = trim($item);
            if ($line === '' || str_starts_with($line, '#')) return false;
            return !preg_match('/^"?(host|hostname|ip|proxy)(\s+address)?"?\s*[,|;\t]\s*"?port"?\s*[,|;\t]/i', $line);
        }));
        if (empty($items)) {
            set_flash('Paste proxy URLs or choose a proxy list file first.', 'error');
            redirect('/my-proxies');
        }
        if (count($items) > 50) {
            set_flash('A maximum of 50 proxies can be tested per request.', 'error');
            redirect('/my-proxies');
        }

        $r = api_request('POST', '/api/user/proxies/bulk', ['urls' => $items], false, 55);
        if (empty($r['ok'])) {
            set_flash((string)($r['error'] ?: 'Bulk proxy test failed.'), 'error');
            redirect('/my-proxies');
        }
        $added = (int)($r['data']['added'] ?? 0);
        $failed = (int)($r['data']['failed'] ?? 0);
        $skipped = (int)($r['data']['skipped'] ?? 0);
        $summary = "Proxy testing complete: {$added} added, {$failed} failed, {$skipped} skipped.";
        $failures = array_filter((array)($r['data']['results'] ?? []), static fn($item) => empty($item['added']) && !empty($item['error']));
        if (!empty($failures)) {
            $details = [];
            foreach (array_slice(array_values($failures), 0, 3) as $failure) {
                $details[] = (string)($failure['masked'] ?? 'Proxy') . ' — ' . (string)($failure['error'] ?? 'failed');
            }
            $summary .= ' ' . implode('; ', $details);
            if (count($failures) > 3) $summary .= '; and more.';
        }
        set_flash(substr($summary, 0, 1200), $added > 0 ? ($failed > 0 ? 'warning' : 'success') : 'error');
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
        <p class="card-subtitle">Every proxy is tested against WhatsApp before it enters your pool.</p>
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
        <input id="proxy-url" name="proxy_url" class="input mono" maxlength="2048" placeholder="http://user:pass@host:port or host:port:user:pass" autocomplete="off" required>
        <p class="small muted" style="margin: 8px 0 0;">Supported: HTTP/HTTPS/SOCKS URLs plus <span class="mono">host:port</span>, <span class="mono">host:port:user:pass</span>, <span class="mono">user:pass@host:port</span>, and pipe/comma/semicolon/tab-separated rows. Shorthand defaults to HTTP. A live WhatsApp connectivity test runs first; credentials are encrypted before storage and never returned to the browser.</p>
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

    <?php if (!empty($proxies)): ?>
      <div class="inline-form" style="margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
        <input id="proxy-search" class="input" type="search" placeholder="Search label, host, or protocol" aria-label="Search proxies" style="flex: 1; min-width: 220px;">
        <select id="proxy-page-size" class="input" aria-label="Proxies per page" style="width: 130px;">
          <option value="10">10 per page</option>
          <option value="25">25 per page</option>
          <option value="50">50 per page</option>
        </select>
      </div>
    <?php endif; ?>

    <?php if (empty($proxies)): ?>
      <div class="empty-state">No private proxies added yet. Add one on the left, then reconnect a WhatsApp node.</div>
    <?php else: ?>
      <div class="table-wrap">
        <table class="data-table" id="proxy-table" style="min-width: 760px;">
          <thead>
            <tr>
              <th>Proxy</th>
              <th>Protocol</th>
              <th class="num-col">Assigned</th>
              <th>Health</th>
              <th>Pre-add Test</th>
              <th class="num-col">Action</th>
            </tr>
          </thead>
          <tbody id="proxy-table-body">
            <?php foreach ($proxies as $p):
              $h = $p['health'] ?? [];
              $cooling = (int)($h['cooldownUntil'] ?? 0) > (int)round(microtime(true) * 1000);
              $searchText = strtolower(trim((string)($p['label'] ?? '') . ' ' . (string)($p['masked'] ?? '') . ' ' . (string)($p['protocol'] ?? '')));
            ?>
              <tr data-proxy-row data-search="<?= e($searchText) ?>">
                <td>
                  <strong><?= e($p['label'] ?? 'Proxy') ?></strong>
                  <div class="mono small muted" style="margin-top: 4px; max-width: 360px; overflow-wrap: anywhere;"><?= e($p['masked'] ?? '') ?></div>
                  <?php if (!empty($h['lastError'])): ?>
                    <div class="small" style="margin-top: 4px; color: var(--danger); max-width: 360px; overflow-wrap: anywhere;"><?= e($h['lastError']) ?></div>
                  <?php endif; ?>
                </td>
                <td><span class="badge"><?= e(strtoupper((string)($p['protocol'] ?? ''))) ?></span></td>
                <td class="num-col mono"><?= (int)($p['assigned'] ?? 0) ?></td>
                <td class="small muted">
                  <span class="mono"><?= (int)($h['success'] ?? 0) ?> ok</span>
                  &middot; <span class="mono"><?= (int)($h['fail'] ?? 0) ?> fail</span><br>
                  <span class="mono"><?= (int)($h['avgLatency'] ?? 0) ?> ms</span>
                  <?php if ($cooling): ?><br><span class="badge badge-danger">Cooldown</span><?php endif; ?>
                </td>
                <td class="small">
                  <?php if (!empty($p['lastTestedAt'])): ?>
                    <span style="color: <?= !empty($p['lastTestOk']) ? 'var(--accent-fg)' : 'var(--danger)' ?>;"><?= !empty($p['lastTestOk']) ? 'Passed' : 'Failed' ?></span>
                    <div class="muted mono"><?= (int)($p['testLatencyMs'] ?? 0) ?> ms</div>
                    <div class="muted"><?= e(fmt_iso_short((string)$p['lastTestedAt'])) ?></div>
                  <?php else: ?>
                    <span class="muted">—</span>
                  <?php endif; ?>
                </td>
                <td class="num-col">
                  <form method="POST" action="/my-proxies" style="margin: 0;" onsubmit="return confirm('Remove this private proxy? Reconnect affected nodes to stop using it.');">
                    <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
                    <input type="hidden" name="action" value="delete">
                    <input type="hidden" name="proxy_id" value="<?= e($p['id'] ?? '') ?>">
                    <button type="submit" class="btn btn-danger btn-sm"><?= icon('trash') ?> Remove</button>
                  </form>
                </td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
      <div id="proxy-empty-search" class="empty-state" style="display: none;">No proxies match your search.</div>
      <div id="proxy-pagination" class="inline-form" style="justify-content: space-between; align-items: center; margin-top: 12px; gap: 8px;">
        <span id="proxy-page-info" class="small muted"></span>
        <div class="inline-form" style="gap: 6px;">
          <button id="proxy-prev" type="button" class="btn btn-secondary btn-sm">Previous</button>
          <button id="proxy-next" type="button" class="btn btn-primary btn-sm">Next</button>
        </div>
      </div>
    <?php endif; ?>
  </div>
</div>

<div class="card" style="margin-top: 18px;">
  <div class="card-header">
    <div>
        <h2 class="card-title">Bulk Add or Upload Proxy File</h2>
        <p class="card-subtitle">URLs, shorthand rows, CSV, or JSON. Every proxy is tested; only working proxies are added.</p>
    </div>
    <span class="badge">Max 50 per request</span>
  </div>
  <form method="POST" action="/my-proxies" enctype="multipart/form-data">
    <input type="hidden" name="_csrf" value="<?= e(csrf_token()) ?>">
    <input type="hidden" name="action" value="bulk">
    <div class="form-group">
      <label class="form-label" for="proxy-urls">Paste proxy URLs</label>
      <textarea id="proxy-urls" name="proxy_urls" class="input mono" rows="7" placeholder="http://user:pass@host:port&#10;host:port:user:pass&#10;user:pass@host:port&#10;host:port|user|pass&#10;host,port,user,pass&#10;socks5://user:pass@host:1080" autocomplete="off"></textarea>
    </div>
    <div class="form-group">
      <label class="form-label" for="proxy-file">Or upload a proxy list file</label>
      <input id="proxy-file" name="proxy_file" type="file" accept=".txt,.conf,.csv,.json,text/plain,text/csv,application/json" class="input">
      <p class="small muted" style="margin: 8px 0 0;">TXT, CSV, and JSON supported. Maximum file size: 1 MB. Blank lines, # comments, and CSV header rows are ignored. JSON may be an array of strings or objects with <span class="mono">url</span>, or <span class="mono">host/port/username/password/protocol/label</span>. If a file is selected, it takes priority over pasted text.</p>
    </div>
    <button type="submit" class="btn btn-primary" <?= (!$enabled || $used >= $limit) ? 'disabled' : '' ?>>
      <?= icon('globe') ?> Test &amp; Add Working Proxies
    </button>
  </form>
</div>

<div class="card" style="margin-top: 18px;">
  <div class="card-header">
    <div>
      <h2 class="card-title">How private proxy routing works</h2>
      <p class="card-subtitle">No shared-pool fallback and no cross-user proxy visibility.</p>
    </div>
  </div>
  <div class="small muted" style="line-height: 1.8;">
    &bull; Every single, bulk, or file-added proxy must pass a live WhatsApp connectivity test first.<br>
    &bull; A node only receives a proxy from its owner's pool.<br>
    &bull; Assignments are sticky per node and balanced across your available proxies.<br>
    &bull; If your pool is empty or disabled, the node connects directly.<br>
    &bull; After adding, removing or changing a proxy, reconnect the node from <a href="/sessions" class="link-btn">WhatsApp Nodes</a>.<br>
    &bull; Use trusted residential/mobile proxy providers for best WhatsApp reliability.
  </div>
</div>
<?php if (!empty($proxies)): ?>
<script>
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll('[data-proxy-row]'));
  var search = document.getElementById('proxy-search');
  var pageSize = document.getElementById('proxy-page-size');
  var prev = document.getElementById('proxy-prev');
  var next = document.getElementById('proxy-next');
  var info = document.getElementById('proxy-page-info');
  var empty = document.getElementById('proxy-empty-search');
  var page = 1;
  var filtered = rows.slice();

  function render() {
    var size = Math.max(1, parseInt(pageSize.value, 10) || 10);
    var pages = Math.max(1, Math.ceil(filtered.length / size));
    page = Math.min(page, pages);
    var start = (page - 1) * size;
    var end = Math.min(start + size, filtered.length);
    rows.forEach(function (row) { row.style.display = 'none'; });
    filtered.slice(start, end).forEach(function (row) { row.style.display = ''; });
    info.textContent = filtered.length
      ? 'Showing ' + (start + 1) + '–' + end + ' of ' + filtered.length + ' proxies'
      : 'No matching proxies';
    empty.style.display = filtered.length ? 'none' : 'block';
    prev.disabled = page <= 1;
    next.disabled = page >= pages;
  }

  function applyFilter() {
    var query = (search.value || '').trim().toLowerCase();
    filtered = rows.filter(function (row) {
      return !query || (row.getAttribute('data-search') || '').indexOf(query) !== -1;
    });
    page = 1;
    render();
  }

  search.addEventListener('input', applyFilter);
  pageSize.addEventListener('change', render);
  prev.addEventListener('click', function () { if (page > 1) { page--; render(); } });
  next.addEventListener('click', function () { page++; render(); });
  render();
})();
</script>
<?php endif; ?>
<?php
render_app_end($ctx);
