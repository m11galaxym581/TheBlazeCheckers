<?php
declare(strict_types=1);

$ctx = app_context();
$pub = $ctx['publicStatus'] ?? [];
$maint = !empty($pub['maintenance']);
$wsUrl = ws_checker_origin();

render_hub_start('WS Checker Specs', $ctx, '/tools/ws-checker');
?>
<div class="card" style="margin-bottom: 20px;">
  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;">
    <div>
      <div class="hero-eyebrow" style="margin-bottom: 10px;">
        <span class="status-dot <?= $maint ? 'warn' : 'online' ?>"></span>
        <span class="mono">ws-checker.richxguyy.com</span>
      </div>
      <h1 class="card-title" style="font-size: 22px; margin-bottom: 6px;">WS CHECKER — WhatsApp Number &amp; Business Verification</h1>
      <p class="muted" style="margin: 0; max-width: 720px; font-size: 13.5px;">
        Full-featured WhatsApp intelligence suite supporting single checks, deduplicated <span class="mono">.txt</span>/<span class="mono">.csv</span> batches, business profile scraping, isolated per-user session pairing, checkpoint recovery, and automated REST API execution.
      </p>
    </div>
    <div style="display: flex; gap: 10px; flex-wrap: wrap;">
      <a href="<?= e($wsUrl) ?>" class="btn btn-primary">Launch WS Checker</a>
      <a href="<?= e($wsUrl . '/signup') ?>" class="btn btn-secondary">Create Account</a>
    </div>
  </div>
</div>

<div class="grid-2" style="margin-bottom: 20px;">
  <div class="card">
    <div class="card-header">
      <h2 class="card-title">Workspace Capabilities</h2>
    </div>
    <div class="crm-kv-list">
      <div class="crm-kv-row"><span class="crm-kv-key">Bulk Verification</span><span class="crm-kv-val">Paste or upload <span class="mono">.txt</span>/<span class="mono">.csv</span>, auto-deduplicate, live filter &amp; retry failed</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Deep Profile Metadata</span><span class="crm-kv-val">Checks registration, public name/username, bio/status, DP, verified business name, category, email, website, address, description &amp; hours</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Session Pairing</span><span class="crm-kv-val">8-digit WhatsApp pairing code inside your isolated <span class="mono">/sessions</span> tab</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Resumable Checkpoints</span><span class="crm-kv-val">Job state persisted on server so interrupted runs resume cleanly</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Support &amp; Observability</span><span class="crm-kv-val">Built-in Support Ticket Desk + real-time Status monitoring</span></div>
    </div>
  </div>

  <div class="card">
    <div class="card-header">
      <h2 class="card-title">Security &amp; Technical Specs</h2>
    </div>
    <div class="crm-kv-list">
      <div class="crm-kv-row"><span class="crm-kv-key">User Identity Model</span><span class="crm-kv-val mono">Non-sequential 8-digit numeric UIDs</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Node Visibility</span><span class="crm-kv-val">Private by default; opt-in shared pool option</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">API Authentication</span><span class="crm-kv-val mono">BLAZE-&lt;32 hex&gt; primary &amp; expiring secondary keys</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Batch API Limit</span><span class="crm-kv-val mono">Up to 100 unique normalized numbers per POST</span></div>
      <div class="crm-kv-row"><span class="crm-kv-key">Storage &amp; Sessions</span><span class="crm-kv-val">PostgreSQL primary store + AES-256-GCM owner backups</span></div>
    </div>
  </div>
</div>

<div class="card">
  <div class="card-header">
    <div>
      <h2 class="card-title">Direct Deep Links</h2>
      <p class="card-subtitle">Jump straight to any WS Checker module on <span class="mono">ws-checker.richxguyy.com</span></p>
    </div>
  </div>
  <div style="display: flex; flex-wrap: wrap; gap: 10px;">
    <a href="<?= e($wsUrl . '/checker') ?>" class="btn btn-primary btn-sm">Number Checker</a>
    <a href="<?= e($wsUrl . '/sessions') ?>" class="btn btn-secondary btn-sm">Pair WhatsApp Node</a>
    <a href="<?= e($wsUrl . '/lists') ?>" class="btn btn-ghost btn-sm">Saved Lists</a>
    <a href="<?= e($wsUrl . '/history') ?>" class="btn btn-ghost btn-sm">Scan History</a>
    <a href="<?= e($wsUrl . '/profile') ?>" class="btn btn-ghost btn-sm">Account &amp; API Keys</a>
    <a href="<?= e($wsUrl . '/docs') ?>" class="btn btn-ghost btn-sm">API Explorer</a>
    <a href="<?= e($wsUrl . '/tickets') ?>" class="btn btn-ghost btn-sm">Support Tickets</a>
  </div>
</div>
<?php
render_hub_end($ctx);
