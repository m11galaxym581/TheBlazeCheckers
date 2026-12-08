<?php
declare(strict_types=1);

$ctx = require_login();
$uid = (string)$ctx['user']['id'];

$prefillNumbers = '';
$selectedListName = '';
$listId = trim((string)($_GET['list'] ?? ''));

$listsRes = api_request('GET', '/api/lists', null, false, 4);
$savedLists = $listsRes['data']['lists'] ?? [];
if ($listId !== '') {
    foreach ($savedLists as $l) {
        if (($l['id'] ?? '') === $listId) {
            $prefillNumbers = implode("\n", $l['numbers'] ?? []);
            $selectedListName = (string)($l['name'] ?? '');
            break;
        }
    }
}

$progRes = api_request('GET', '/api/progress/' . rawurlencode($uid), null, false, 3);
$initialProgress = $progRes['data']['progress'] ?? null;
$initialResults = $progRes['data']['results'] ?? ['reg' => [], 'unreg' => [], 'failed' => []];

$resumeRes = api_request('GET', '/api/resume-info/' . rawurlencode($uid), null, false, 3);
$resumeJob = $resumeRes['data']['job'] ?? null;
$resumeCount = is_array($resumeJob['remaining'] ?? null) ? count($resumeJob['remaining']) : 0;

$initialPayload = json_encode([
    'uid' => $uid,
    'progress' => $initialProgress,
    'results' => $initialResults,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

render_app_start('Number Checker', '/checker', $ctx);
?>
<div id="checker-root" data-init="<?= e($initialPayload) ?>">
  <?php if ($selectedListName !== ''): ?>
    <div class="alert alert-info">
      <span>Loaded numbers from saved list <strong><?= e($selectedListName) ?></strong>.</span>
    </div>
  <?php endif; ?>

  <?php if ($resumeCount > 0): ?>
    <div class="alert alert-warning">
      <span>Interrupted job detected with <strong><?= number_format($resumeCount) ?></strong> remaining numbers.</span>
      <button type="button" class="btn btn-amber btn-sm" onclick="checkerResumeJob()">Resume Job</button>
    </div>
  <?php endif; ?>

  <div class="grid-2" style="align-items: start;">
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Target Numbers</h2>
          <p class="card-subtitle">Paste numbers or drop a `.txt` / `.csv` file</p>
        </div>
        <span id="num-preview" class="badge mono">0 valid / 0 duplicate</span>
      </div>

      <div class="form-group">
        <textarea
          id="numbers-input"
          class="textarea dropzone-area"
          placeholder="919876543210&#10;14155550199&#10;Or drag and drop a .txt/.csv file here..."
        ><?= e($prefillNumbers) ?></textarea>
      </div>

      <div class="inline-form" style="margin-bottom: 14px;">
        <label class="btn btn-secondary btn-sm" style="cursor: pointer;">
          <?= icon('upload') ?> Upload File
          <input type="file" id="file-upload" accept=".txt,.csv,text/plain,text/csv" style="display: none;">
        </label>
        <button type="button" class="btn btn-ghost btn-sm" onclick="checkerCleanDuplicates()">Clean Duplicates</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="checkerCopyInput()"><?= icon('copy') ?> Copy</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="checkerClearAll()"><?= icon('trash') ?> Clear</button>
      </div>

      <?php if (!empty($savedLists)): ?>
        <div class="form-group" style="margin-bottom: 14px;">
          <label class="form-label" for="quick-list-select">Load Saved List</label>
          <select id="quick-list-select" class="select" onchange="if(this.value) location.href='/checker?list='+encodeURIComponent(this.value)">
            <option value="">Choose a saved list...</option>
            <?php foreach ($savedLists as $l): ?>
              <option value="<?= e($l['id']) ?>" <?= ($listId === ($l['id'] ?? '')) ? 'selected' : '' ?>>
                <?= e($l['name']) ?> (<?= count($l['numbers'] ?? []) ?>)
              </option>
            <?php endforeach; ?>
          </select>
        </div>
      <?php endif; ?>

      <div class="form-group" style="margin-bottom: 14px;">
        <label class="form-label" for="scan-mode">Scan Engine Profile</label>
        <select id="scan-mode" class="select">
          <option value="deep" selected>Deep Profile (Name, Bio, DP &amp; Business · Best &lt; 500)</option>
          <option value="safe_10k">Safe 10k USync (Validation Only · High Volume)</option>
          <option value="fast_10k">Turbo 10k USync (Validation Only · Higher Risk)</option>
        </select>
        <div class="small muted" style="margin-top: 6px; line-height: 1.45;">
          Deep Profile is the default and returns every public field WhatsApp exposes: name when available, username, bio/status, DP, verified business name, category, email, website, address, description, and hours. Personal display names are not public for every number. Safe/Turbo are validation-only modes for high-volume checks.
        </div>
      </div>

      <div class="inline-form">
        <button type="button" id="btn-start-check" class="btn btn-primary" onclick="checkerStart()" style="flex: 1;"><?= icon('play') ?> Start Check</button>
        <button type="button" id="btn-abort-check" class="btn btn-danger" onclick="checkerAbort()" disabled><?= icon('stop') ?> Abort</button>
      </div>

      <details style="margin-top: 16px; border-top: 1px solid var(--border); padding-top: 12px;">
        <summary class="small muted" style="cursor: pointer; font-weight: 500;">Save current numbers as a reusable list</summary>
        <div class="inline-form" style="margin-top: 10px;">
          <input type="text" id="save-list-name" class="input" placeholder="List name (e.g. Batch 1)" style="flex: 1;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="checkerSaveList()">Save List</button>
        </div>
      </details>
    </div>

    <div style="display: grid; gap: 16px;">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Live Progress</h2>
            <p class="card-subtitle" id="status-label">Idle — awaiting targets</p>
          </div>
          <span class="badge mono" id="progress-pct">0%</span>
        </div>

        <div class="progress-bar-track" style="margin-bottom: 14px;">
          <div id="progress-bar-fill" class="progress-bar-fill"></div>
        </div>

        <div class="stats-grid" style="margin-bottom: 0; grid-template-columns: repeat(4, minmax(0, 1fr));">
          <div class="stat-card" style="padding: 10px 12px;">
            <div class="stat-label">Checked</div>
            <div class="stat-value mono" style="font-size: 17px;" id="m-checked">0 / 0</div>
          </div>
          <div class="stat-card" style="padding: 10px 12px;">
            <div class="stat-label">Speed</div>
            <div class="stat-value mono" style="font-size: 17px;" id="m-speed">0/s</div>
          </div>
          <div class="stat-card" style="padding: 10px 12px;">
            <div class="stat-label">ETA</div>
            <div class="stat-value mono" style="font-size: 17px;" id="m-eta">--</div>
          </div>
          <div class="stat-card" style="padding: 10px 12px;">
            <div class="stat-label">Nodes</div>
            <div class="stat-value mono" style="font-size: 17px;" id="m-nodes">--</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="seg-tabs" role="tablist">
            <button type="button" class="seg-tab active" data-res-tab="reg" onclick="checkerSwitchTab('reg', this)">
              Found (<span id="count-reg">0</span>)
            </button>
            <button type="button" class="seg-tab" data-res-tab="unreg" onclick="checkerSwitchTab('unreg', this)">
              Unregistered (<span id="count-unreg">0</span>)
            </button>
            <button type="button" class="seg-tab" data-res-tab="failed" onclick="checkerSwitchTab('failed', this)">
              Failed (<span id="count-failed">0</span>)
            </button>
          </div>

          <div class="seg-tabs" id="reg-subfilters">
            <button type="button" class="seg-tab active" data-subfilter="ALL" onclick="checkerSetFilter('ALL', this)">All</button>
            <button type="button" class="seg-tab" data-subfilter="BIZ" onclick="checkerSetFilter('BIZ', this)">Business</button>
            <button type="button" class="seg-tab" data-subfilter="DP" onclick="checkerSetFilter('DP', this)">Has DP</button>
          </div>
        </div>

        <div class="inline-form" style="margin-bottom: 12px;">
          <input type="search" id="result-search" class="input" placeholder="Search number, name, username, bio, business..." style="flex: 1;" oninput="checkerRenderResults()">
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkerCopyCurrent()">Copy Tab</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkerRetryFailed()">Retry Failed</button>
        </div>

        <div id="result-list" class="table-wrap" style="max-height: 360px; overflow-y: auto;">
          <div class="empty-state" style="border: none;">Awaiting targets...</div>
        </div>
        <div id="render-limit-note" class="small muted hidden" style="margin-top: 8px;">
          Showing first 150 rows. Use CSV or TXT export to view all results.
        </div>

        <div class="inline-form" style="margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border);">
          <button type="button" class="btn btn-secondary btn-sm" onclick="checkerDownload('csv')"><?= icon('download') ?> Download CSV</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="checkerDownload('txt')"><?= icon('download') ?> Download TXT</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkerCopyAll()"><?= icon('copy') ?> Copy All Results</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkerShareLink()"><?= icon('webhook') ?> Share Link</button>
        </div>
        <div id="share-link-out" class="small muted hidden" style="margin-top: 8px;"></div>
      </div>
    </div>
  </div>
</div>
<?php
render_app_end($ctx, ['/php-assets/checker.js']);
