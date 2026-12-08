(function () {
  'use strict';

  const root = document.getElementById('checker-root');
  if (!root) return;

  let init = {};
  try { init = JSON.parse(root.getAttribute('data-init') || '{}'); } catch (e) {}

  const UID = String(init.uid || '');
  let regNums = (init.results && Array.isArray(init.results.reg)) ? init.results.reg : [];
  let unregNums = (init.results && Array.isArray(init.results.unreg)) ? init.results.unreg : [];
  let failedNums = (init.results && Array.isArray(init.results.failed)) ? init.results.failed : [];
  let liveCounts = null;
  let activeTab = 'reg';
  let activeFilter = 'ALL';
  let checking = false;
  let pollTimer = null;
  let startedAt = Date.now();
  let lastDuration = 0;

  const ta = document.getElementById('numbers-input');
  const fileInp = document.getElementById('file-upload');

  function normalizeNumbers() {
    const raw = String(ta?.value || '');
    const seen = new Set();
    let dup = 0;
    const nums = raw
      .split(/[\r\n,;\s]+/)
      .map(function (s) { return s.replace(/[^0-9]/g, ''); })
      .filter(function (s) { return s.length >= 7 && s.length <= 15; })
      .filter(function (s) {
        if (seen.has(s)) { dup++; return false; }
        seen.add(s);
        return true;
      });
    return { nums: nums, dup: dup };
  }

  function updatePreview() {
    const res = normalizeNumbers();
    const el = document.getElementById('num-preview');
    if (el) el.textContent = res.nums.length + ' valid / ' + res.dup + ' duplicate';
  }

  if (ta) {
    ta.addEventListener('input', updatePreview);
    ta.addEventListener('dragover', function (e) { e.preventDefault(); ta.classList.add('dragover'); });
    ta.addEventListener('dragleave', function () { ta.classList.remove('dragover'); });
    ta.addEventListener('drop', function (e) {
      e.preventDefault();
      ta.classList.remove('dragover');
      if (e.dataTransfer?.files?.[0]) readUploadedFile(e.dataTransfer.files[0]);
    });
  }

  if (fileInp) {
    fileInp.addEventListener('change', function () {
      if (this.files?.[0]) readUploadedFile(this.files[0]);
      this.value = '';
    });
  }

  function readUploadedFile(file) {
    const reader = new FileReader();
    reader.onload = function (ev) {
      if (ta) ta.value = String(ev.target?.result || '');
      updatePreview();
      window.toast('Loaded ' + file.name, 'success');
    };
    reader.readAsText(file);
  }

  window.checkerCleanDuplicates = function () {
    const res = normalizeNumbers();
    if (ta) ta.value = res.nums.join('\n');
    updatePreview();
    window.toast('Kept ' + res.nums.length + ' unique numbers (' + res.dup + ' duplicates removed)', 'success');
  };

  window.checkerCopyInput = function () {
    const res = normalizeNumbers();
    window.copyText(res.nums.join('\n'), 'Copied ' + res.nums.length + ' numbers');
  };

  window.checkerClearAll = function () {
    if (ta) ta.value = '';
    updatePreview();
    regNums = [];
    unregNums = [];
    failedNums = [];
    setMetrics(0, 0, 0, '--', '--', 'Idle — awaiting targets');
    renderCounts();
    window.checkerRenderResults();
  };

  window.checkerApplyTemplate = function (sel) {
    if (!sel.value) return;
    const opt = sel.options[sel.selectedIndex];
    const mode = opt.dataset.deep === '1' ? 'deep' : 'safe_10k';
    const modeSelect = document.getElementById('scan-mode');
    if (modeSelect) modeSelect.value = mode;
    window.toast('Applied template (' + sel.value + ', deep scan: ' + (opt.dataset.deep === '1' ? 'on' : 'off') + ')', 'info');
  };

  window.checkerSaveList = async function () {
    const res = normalizeNumbers();
    if (!res.nums.length) return window.toast('Enter valid numbers first', 'error');
    const inp = document.getElementById('save-list-name');
    const name = (inp?.value || '').trim() || ('List ' + new Date().toLocaleDateString());
    try {
      const r = await window.apiFetch('/api/lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, numbers: res.nums })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Could not save list');
      if (inp) inp.value = '';
      window.toast('Saved list "' + name + '" (' + res.nums.length + ' numbers)', 'success');
    } catch (e) {
      window.toast(e.message || 'Save failed', 'error');
    }
  };

  function setRunningUI(isRunning) {
    checking = isRunning;
    const startBtn = document.getElementById('btn-start-check');
    const abortBtn = document.getElementById('btn-abort-check');
    if (startBtn) {
      startBtn.disabled = isRunning;
      startBtn.innerHTML = isRunning
        ? '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg> Running Check...'
        : '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg> Start Check';
    }
    if (abortBtn) abortBtn.disabled = !isRunning;
  }

  function formatDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) return h + 'h ' + (m % 60) + 'm ' + (s % 60) + 's';
    if (m > 0) return m + 'm ' + (s % 60) + 's';
    return s + 's';
  }

  function calcEta(current, total) {
    if (current <= 0 || !startedAt) return '--';
    const elapsedSec = Math.max(1, (Date.now() - startedAt) / 1000);
    const rate = current / elapsedSec;
    if (rate <= 0) return '--';
    const rem = (total - current) / rate;
    return rem < 60 ? '~' + Math.ceil(rem) + 's' : '~' + Math.ceil(rem / 60) + 'm';
  }

  function setMetrics(current, total, speed, eta, nodes, statusLabel) {
    const pct = total > 0 ? Math.min(100, Math.floor((current / total) * 100)) : 0;
    const bar = document.getElementById('progress-bar-fill');
    const pctEl = document.getElementById('progress-pct');
    const chEl = document.getElementById('m-checked');
    const spEl = document.getElementById('m-speed');
    const etaEl = document.getElementById('m-eta');
    const ndEl = document.getElementById('m-nodes');
    const stEl = document.getElementById('status-label');
    if (bar) bar.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
    if (chEl) chEl.textContent = current + ' / ' + total;
    if (spEl) spEl.textContent = speed + '/s';
    if (etaEl) etaEl.textContent = eta;
    if (ndEl) ndEl.textContent = nodes;
    if (stEl && statusLabel) stEl.textContent = statusLabel;
  }

  function renderCounts() {
    const r = document.getElementById('count-reg');
    const u = document.getElementById('count-unreg');
    const f = document.getElementById('count-failed');
    if (r) r.textContent = String(liveCounts ? liveCounts.reg : regNums.length);
    if (u) u.textContent = String(liveCounts ? liveCounts.unreg : unregNums.length);
    if (f) f.textContent = String(liveCounts ? liveCounts.failed : failedNums.length);
  }

  function itemNum(x) {
    return typeof x === 'object' && x !== null ? String(x.num || '') : String(x || '');
  }

  function profileText(value) {
    const text = value === undefined || value === null ? '' : String(value).trim();
    return text || 'Not publicly available';
  }

  function profileHasDp(item) {
    if (!item || typeof item !== 'object') return false;
    return item.dpStatus === 'available' || (/^https?:\/\//i.test(item.dp || '') && item.dp !== 'No DP');
  }

  function profileHoursText(item) {
    const hours = Array.isArray(item?.bizHours) ? item.bizHours : [];
    if (!hours.length) return '';
    return hours.map(function (h) {
      const day = h.day_of_week || h.day || '';
      const mode = h.mode || '';
      if (mode === 'specific' && h.open_time !== undefined && h.close_time !== undefined) {
        return day + ': ' + String(h.open_time).padStart(4, '0') + '-' + String(h.close_time).padStart(4, '0');
      }
      return [day, mode].filter(Boolean).join(': ');
    }).join(' | ');
  }

  function profileDetailsHtml(item) {
    if (!item || typeof item !== 'object') return '';
    const lines = [
      '<b>Name:</b> ' + window.escHtml(profileText(item.name)),
      '<b>Username:</b> ' + window.escHtml(item.username ? '@' + item.username : profileText('')),
      '<b>Bio/Status:</b> ' + window.escHtml(profileText(item.about))
    ];
    if (item.isBiz || item.bizName || item.bizCategory || item.bizEmail || item.bizWebsite || item.bizAddress || item.bizDescription) {
      lines.push('<b>Business:</b> ' + window.escHtml(profileText(item.bizName)));
      lines.push('<b>Category:</b> ' + window.escHtml(profileText(item.bizCategory)));
      lines.push('<b>Email:</b> ' + window.escHtml(profileText(item.bizEmail)));
      lines.push('<b>Website:</b> ' + window.escHtml(profileText(item.bizWebsite)));
      lines.push('<b>Address:</b> ' + window.escHtml(profileText(item.bizAddress)));
      lines.push('<b>Description:</b> ' + window.escHtml(profileText(item.bizDescription)));
      const hours = profileHoursText(item);
      if (hours) lines.push('<b>Hours (' + window.escHtml(profileText(item.bizHoursTimezone)) + '):</b> ' + window.escHtml(hours));
    }
    return '<div class="muted small" style="margin-top:4px;line-height:1.45;">' + lines.join('<br>') + '</div>';
  }

  window.checkerSwitchTab = function (tab, btn) {
    activeTab = tab;
    document.querySelectorAll('[data-res-tab]').forEach(function (el) { el.classList.remove('active'); });
    if (btn) btn.classList.add('active');
    const sub = document.getElementById('reg-subfilters');
    if (sub) sub.classList.toggle('hidden', tab !== 'reg');
    window.checkerRenderResults();
  };

  window.checkerSetFilter = function (f, btn) {
    activeFilter = f;
    document.querySelectorAll('[data-subfilter]').forEach(function (el) { el.classList.remove('active'); });
    if (btn) btn.classList.add('active');
    window.checkerRenderResults();
  };

  window.checkerRenderResults = function () {
    const box = document.getElementById('result-list');
    const limitNote = document.getElementById('render-limit-note');
    if (!box) return;
    let list = activeTab === 'reg' ? regNums : (activeTab === 'failed' ? failedNums : unregNums);
    if (activeTab === 'reg') {
      if (activeFilter === 'BIZ') list = list.filter(function (x) { return !!x.isBiz; });
      if (activeFilter === 'DP') list = list.filter(profileHasDp);
    }
    const q = (document.getElementById('result-search')?.value || '').trim().toLowerCase();
    if (q) {
      list = list.filter(function (x) {
        const hay = [itemNum(x), x?.name || '', x?.username || '', x?.about || '', x?.bizName || '', x?.bizCategory || '', x?.bizEmail || '', x?.bizWebsite || '', x?.bizAddress || '', x?.bizDescription || ''].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }
    const truncated = list.length > 150;
    if (limitNote) limitNote.classList.toggle('hidden', !truncated);

    const visible = list.slice(0, 150);
    if (!visible.length) {
      box.innerHTML = '<div class="empty-state" style="border:none;">No matching results in this view.</div>';
      return;
    }

    box.innerHTML = visible.map(function (item, idx) {
      const num = itemNum(item);
      const isBiz = typeof item === 'object' && !!item.isBiz;
      const dp = typeof item === 'object' ? (item.dp || '') : '';
      const safeDp = profileHasDp(item) && /^https?:\/\//i.test(dp) ? dp : '';
      const badgeClass = activeTab === 'failed' ? 'badge-warning' : (activeTab === 'unreg' ? 'badge-danger' : (isBiz ? 'badge-warning' : 'badge-success'));
      const badgeLabel = activeTab === 'failed' ? 'Failed' : (activeTab === 'unreg' ? 'Unregistered' : (isBiz ? 'Business' : 'Registered'));

      return '<div class="result-row">' +
        '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
          '<span class="mono muted small">' + (idx + 1) + '.</span>' +
          (safeDp ? '<img class="avatar-mini" src="' + window.escHtml(safeDp) + '" alt="">' : '') +
          '<div style="min-width:0;">' +
            '<div class="mono" style="font-weight:600;">' + window.escHtml(num) + ' <span class="badge ' + badgeClass + '">' + badgeLabel + '</span></div>' +
            profileDetailsHtml(item) +
          '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-ghost btn-sm" onclick="copyText(\'' + window.escHtml(num) + '\', \'Copied ' + window.escHtml(num) + '\')">Copy</button>' +
      '</div>';
    }).join('');
  };

  function beginPolling() {
    if (pollTimer) clearInterval(pollTimer);
    setRunningUI(true);
    pollTimer = setInterval(pollOnce, 1000);
    pollOnce();
  }

  async function hydrateFullResults() {
    try {
      const r = await window.apiFetch('/api/progress/' + encodeURIComponent(UID));
      const d = await r.json();
      if (d && d.results) {
        liveCounts = null;
        regNums = d.results.reg || [];
        unregNums = d.results.unreg || [];
        failedNums = d.results.failed || [];
        renderCounts();
        window.checkerRenderResults();
      }
    } catch (e) {}
  }

  async function pollOnce() {
    try {
      const r = await window.apiFetch('/api/progress/' + encodeURIComponent(UID) + '?lite=1');
      const d = await r.json();
      const p = d.progress;
      if (!p) return;

      const sp = ((p.current || 0) / Math.max(1, (Date.now() - startedAt) / 1000)).toFixed(1);
      const eta = calcEta(p.current || 0, p.total || 0);
      const stLabel = p.phaseNote ? String(p.phaseNote) : ('Status: ' + (p.status || 'Running'));
      setMetrics(p.current || 0, p.total || 0, sp, eta, String(p.nodes || '--'), stLabel);

      if (d.counts) liveCounts = d.counts;
      if (d.results) {
        regNums = d.results.reg || [];
        unregNums = d.results.unreg || [];
        failedNums = d.results.failed || [];
        renderCounts();
        if (regNums.length <= 150 && unregNums.length <= 150) window.checkerRenderResults();
      }

      if (['Completed', 'Cancelled', 'Error'].includes(p.status)) {
        clearInterval(pollTimer);
        pollTimer = null;
        setRunningUI(false);
        lastDuration = Date.now() - startedAt;
        await hydrateFullResults();
        if (p.status === 'Completed') {
          setMetrics(p.total || 0, p.total || 0, sp, 'Done (' + formatDuration(lastDuration) + ')', String(p.nodes || '--'), 'Completed in ' + formatDuration(lastDuration));
          window.toast('Scan complete: ' + regNums.length + ' registered found', 'success');
        } else {
          window.toast(p.error || ('Job ' + p.status.toLowerCase()), 'error');
        }
      }
    } catch (e) {}
  }

  window.checkerStart = async function () {
    if (checking) return;
    const nums = normalizeNumbers().nums;
    if (!nums.length) return window.toast('Please provide valid phone numbers', 'error');
    const mode = document.getElementById('scan-mode')?.value || 'deep';

    startedAt = Date.now();
    liveCounts = null;
    regNums = []; unregNums = []; failedNums = [];
    renderCounts();
    window.checkerRenderResults();
    setRunningUI(true);
    setMetrics(0, nums.length, '0.0', '--', '--', 'Starting verification...');

    try {
      const r = await window.apiFetch('/api/start-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: UID, numbers: nums, mode: mode })
      });
      const d = await r.json();
      if (!d.ok) {
        setRunningUI(false);
        setMetrics(0, 0, 0, '--', '--', 'Idle — awaiting targets');
        return window.toast(d.error || 'Failed to start job', 'error');
      }
      if (d.queued) {
        setRunningUI(false);
        setMetrics(0, nums.length, 0, '--', '--', 'Queued at position #' + d.position);
        return window.toast('Queued at position #' + d.position, 'info');
      }
      beginPolling();
    } catch (e) {
      setRunningUI(false);
      setMetrics(0, nums.length, 0, '--', '--', 'Idle — awaiting targets');
      const detail = e && e.message ? String(e.message) : 'Failed to fetch';
      window.toast('Could not start check: ' + detail, 'error');
    }
  };

  window.checkerAbort = async function () {
    if (!checking) return;
    try {
      await window.apiFetch('/api/cancel/' + encodeURIComponent(UID), { method: 'POST' });
      window.toast('Abort signal sent', 'info');
    } catch (e) {}
  };

  window.checkerResumeJob = async function () {
    try {
      const r = await window.apiFetch('/api/resume-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: UID })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Could not resume');
      startedAt = Date.now();
      window.toast(d.queued ? 'Resumed job queued' : 'Resuming ' + d.remaining + ' numbers', 'success');
      if (!d.queued) beginPolling();
    } catch (e) {
      window.toast(e.message || 'Resume failed', 'error');
    }
  };

  window.checkerCopyCurrent = function () {
    const list = (activeTab === 'reg' ? regNums : (activeTab === 'failed' ? failedNums : unregNums)).map(itemNum).filter(Boolean);
    if (!list.length) return window.toast('Nothing in current tab', 'error');
    window.copyText(list.join('\n'), 'Copied ' + list.length + ' numbers');
  };

  window.checkerCopyAll = function () {
    const all = [].concat(regNums.map(itemNum), unregNums.map(itemNum), failedNums.map(itemNum)).filter(Boolean);
    if (!all.length) return window.toast('No results to copy', 'error');
    window.copyText(all.join('\n'), 'Copied all ' + all.length + ' numbers');
  };

  window.checkerRetryFailed = function () {
    const list = failedNums.map(itemNum).filter(Boolean);
    if (!list.length) return window.toast('No failed numbers to retry', 'error');
    if (ta) ta.value = list.join('\n');
    updatePreview();
    window.toast('Loaded ' + list.length + ' failed numbers back into input', 'success');
  };

  window.checkerDownload = function (fmt) {
    if (!regNums.length && !unregNums.length && !failedNums.length) {
      return window.toast('No results to export yet', 'error');
    }
    if (fmt === 'csv') {
      const headers = ['Number', 'AccountType', 'Name', 'NameSource', 'Username', 'Bio/Status', 'StatusSetAt', 'ProfilePicture', 'ProfilePictureStatus', 'BusinessName', 'VerifiedLevel', 'Category', 'Email', 'Website', 'Websites', 'Address', 'Description', 'BusinessHoursTimezone', 'BusinessHours', 'ProfileEnriched'];
      const clean = function (v) { return '"' + String(v === undefined || v === null || v === '' ? 'Not publicly available' : v).replace(/"/g, '""') + '"'; };
      let csv = headers.join(',') + '\n';
      regNums.forEach(function (r) {
        csv += [
          clean(r.num || r), clean(r.isBiz ? 'Business' : 'Normal'), clean(r.name), clean(r.nameSource),
          clean(r.username ? '@' + r.username : ''), clean(r.about), clean(r.statusSetAt), clean(r.dp), clean(r.dpStatus),
          clean(r.bizName), clean(r.bizVerifiedLevel), clean(r.bizCategory), clean(r.bizEmail), clean(r.bizWebsite),
          clean((r.bizWebsites || []).join(' | ')), clean(r.bizAddress), clean(r.bizDescription), clean(r.bizHoursTimezone),
          clean(profileHoursText(r)), clean(r.profileEnriched ? 'yes' : 'no')
        ].join(',') + '\n';
      });
      unregNums.forEach(function (u) { csv += [clean(itemNum(u)), clean('Unregistered'), ...headers.slice(2).map(function () { return clean(''); })].join(',') + '\n'; });
      failedNums.forEach(function (u) { csv += [clean(itemNum(u)), clean('Failed'), ...headers.slice(2).map(function () { return clean(''); })].join(',') + '\n'; });
      window.downloadFile('WSCheck_' + UID + '_' + Date.now() + '.csv', 'text/csv;charset=utf-8', csv);
    } else {
      let txt = 'WS CHECKER v2 — RESULT REPORT\n';
      txt += 'Date: ' + new Date().toLocaleString() + '\n';
      txt += 'Registered: ' + regNums.length + ' | Unregistered: ' + unregNums.length + ' | Failed: ' + failedNums.length + '\n\n';
      txt += '--- REGISTERED ---\n';
      txt += regNums.map(function (r) {
        const lines = [
          (r.num || r) + (r.isBiz ? ' (BUSINESS)' : ' (PERSONAL)'),
          '  Name: ' + profileText(r.name),
          '  Name source: ' + profileText(r.nameSource),
          '  Username: ' + (r.username ? '@' + r.username : profileText('')),
          '  Bio/Status: ' + profileText(r.about),
          '  Status set at: ' + profileText(r.statusSetAt),
          '  Profile picture: ' + profileText(r.dp),
          '  Profile picture status: ' + profileText(r.dpStatus)
        ];
        if (r.isBiz || r.bizName || r.bizCategory || r.bizEmail || r.bizWebsite || r.bizAddress || r.bizDescription) {
          lines.push(
            '  Business name: ' + profileText(r.bizName),
            '  Verified level: ' + profileText(r.bizVerifiedLevel),
            '  Category: ' + profileText(r.bizCategory),
            '  Email: ' + profileText(r.bizEmail),
            '  Website: ' + profileText(r.bizWebsite),
            '  Address: ' + profileText(r.bizAddress),
            '  Description: ' + profileText(r.bizDescription),
            '  Hours: ' + profileText(profileHoursText(r))
          );
        }
        return lines.join('\n');
      }).join('\n\n') || 'None';
      txt += '\n\n--- UNREGISTERED ---\n' + (unregNums.map(itemNum).join('\n') || 'None') + '\n\n';
      txt += '--- FAILED ---\n' + (failedNums.map(itemNum).join('\n') || 'None') + '\n';
      window.downloadFile('WSCheck_' + UID + '_' + Date.now() + '.txt', 'text/plain;charset=utf-8', txt);
    }
  };

  window.checkerShareLink = async function () {
    try {
      const r = await window.apiFetch('/api/share-result', { method: 'POST' });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Share failed');
      const fullUrl = location.origin + d.url;
      const out = document.getElementById('share-link-out');
      if (out) {
        out.classList.remove('hidden');
        out.innerHTML = 'Public 24h Share Link: <a href="' + window.escHtml(d.url) + '" target="_blank" class="link-btn mono">' + window.escHtml(fullUrl) + '</a> ' +
          '<button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px;" onclick="copyText(\'' + window.escHtml(fullUrl) + '\', \'Share link copied\')">Copy</button>';
      }
      window.toast('Share link generated', 'success');
    } catch (e) {
      window.toast(e.message || 'Could not create share link', 'error');
    }
  };

  // Hydrate initial server-side progress/results immediately
  updatePreview();
  renderCounts();
  window.checkerRenderResults();
  if (init.progress && !['Completed', 'Cancelled', 'Error', 'Idle'].includes(init.progress.status)) {
    beginPolling();
  }
})();
