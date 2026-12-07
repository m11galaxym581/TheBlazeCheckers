<?php
declare(strict_types=1);

check_maintenance_gate();
$ctx = app_context();
$pub = $ctx['publicStatus'];
$maint = !empty($pub['maintenance']);
$statusSummary = public_status_summary($pub);
$auth = $ctx['auth'];

render_public_start('WhatsApp Verification Suite', $ctx, '/');
?>
<section class="hero-split">
  <div>
    <div class="hero-eyebrow">
      <span class="status-dot <?= e($statusSummary['class']) ?>"></span>
      <?= e($statusSummary['label']) ?>
    </div>
    <h1 class="hero-h1">Verify WhatsApp numbers cleanly, inside your own isolated workspace.</h1>
    <p class="hero-lead">
      Run single or bulk verification batches, connect strictly private WhatsApp nodes isolated to your account, manage saved lists, and automate workflows through our REST API.
    </p>
    <div style="display: flex; gap: 12px; flex-wrap: wrap;">
      <?php if ($auth): ?>
        <a href="/dashboard" class="btn btn-primary">Open Dashboard</a>
        <a href="/checker" class="btn btn-secondary">Launch Number Checker</a>
      <?php else: ?>
        <a href="/login" class="btn btn-primary">Sign In to Workspace</a>
        <a href="/signup" class="btn btn-secondary">Create Account</a>
      <?php endif; ?>
      <a href="<?= e(status_origin()) ?>" class="btn btn-ghost">Service Status</a>
    </div>
  </div>

  <div class="card">
    <div class="card-header">
      <div>
        <h2 class="card-title">Workspace Isolation</h2>
        <p class="card-subtitle">Private by default across every user account</p>
      </div>
      <span class="badge <?= $maint ? 'badge-warning' : 'badge-success' ?>">
        <?= $maint ? 'Maintenance' : 'Online' ?>
      </span>
    </div>
    <ul style="margin: 0; padding-left: 18px; color: var(--text-muted); display: grid; gap: 10px; font-size: 13.5px;">
      <li><strong style="color: var(--text);">Private Nodes:</strong> Paired WhatsApp sessions belong strictly to your account and never appear in other users' dashboards or public views.</li>
      <li><strong style="color: var(--text);">Scoped History &amp; Lists:</strong> Scan results, checkpoints, saved target lists, webhooks, and API keys are isolated per account.</li>
      <li><strong style="color: var(--text);">Role Separation:</strong> Administrative controls and system telemetry are strictly hidden from regular accounts and public pages.</li>
    </ul>
  </div>
</section>

<section class="grid-3">
  <div class="card">
    <h3 class="card-title" style="margin-bottom: 6px;">Bulk Number Checker</h3>
    <p class="muted" style="margin: 0; font-size: 13px;">
      Upload `.txt` or `.csv` batches, deduplicate numbers, detect Business accounts, filter results live, retry failed entries, and export clean reports.
    </p>
  </div>
  <div class="card">
    <h3 class="card-title" style="margin-bottom: 6px;">Dedicated Pairing</h3>
    <p class="muted" style="margin: 0; font-size: 13px;">
      Link your WhatsApp session using an 8-digit pairing code directly inside your Sessions page with full connect, reconnect, and delete control.
    </p>
  </div>
  <div class="card">
    <h3 class="card-title" style="margin-bottom: 6px;">REST API &amp; Webhooks</h3>
    <p class="muted" style="margin: 0; font-size: 13px;">
      Embed live single or batch checks into your external tools with scoped primary/secondary API keys and signed webhook notifications.
    </p>
  </div>
</section>
<?php
render_public_end($ctx);
