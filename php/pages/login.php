<?php
declare(strict_types=1);

$ctx = app_context();
if ($ctx['auth'] !== null) {
    redirect('/dashboard');
}

$nextRaw = (string)($_GET['next'] ?? $_POST['next'] ?? '/dashboard');
$next = (str_starts_with($nextRaw, '/') && !str_starts_with($nextRaw, '//')) ? $nextRaw : '/dashboard';

$errorMsg = '';
$identifierVal = '';
$challengeRes = api_request('GET', '/api/human-challenge', null, false, 4);
$challenge = is_array($challengeRes['data']['challenge'] ?? null) ? $challengeRes['data']['challenge'] : [];
$challengeReady = !empty($challenge['question']) && !empty($challenge['token']);

if (is_post()) {
    $identifierVal = trim((string)($_POST['identifier'] ?? ''));
    $password = (string)($_POST['password'] ?? '');

    if ($identifierVal === '' || $password === '') {
        $errorMsg = 'Please enter both your username (or ID/email) and password.';
    } else {
        $res = api_request('POST', '/api/login', [
            'identifier' => $identifierVal,
            'password' => $password,
            'challengeToken' => (string)($_POST['challengeToken'] ?? ''),
            'challengeAnswer' => (string)($_POST['challengeAnswer'] ?? ''),
        ], true, 10);

        if ($res['ok']) {
            set_flash('Signed in successfully.', 'success');
            redirect($next);
        } else {
            $errorMsg = (string)($res['error'] ?: 'Invalid credentials or login unavailable.');
        }
    }
}

render_public_start('Sign In', $ctx, '/login');
?>
<div class="auth-wrap">
  <div class="auth-card">
    <div class="auth-head">
      <img src="<?= e(brand_logo_src($ctx['brand'])) ?>" alt="<?= e($ctx['brand']['appName']) ?>" width="44" height="44">
      <h1>Sign in to <?= e($ctx['brand']['appName']) ?></h1>
      <p>Use your username, email, or account ID and password.</p>
    </div>

    <?php if ($errorMsg !== ''): ?>
      <div class="alert alert-error" role="alert">
        <span><?= e($errorMsg) ?></span>
      </div>
    <?php endif; ?>

    <form method="POST" action="/login" novalidate>
      <input type="hidden" name="next" value="<?= e($next) ?>">
      <div class="form-group">
        <label class="form-label" for="login-identifier">Username, Email, or ID</label>
        <input
          class="input"
          id="login-identifier"
          name="identifier"
          type="text"
          autocomplete="username"
          value="<?= e($identifierVal) ?>"
          placeholder="e.g. admin or john_doe"
          required
          autofocus
        >
      </div>
      <div class="form-group">
        <label class="form-label" for="login-password">Password</label>
        <input
          class="input"
          id="login-password"
          name="password"
          type="password"
          autocomplete="current-password"
          placeholder="Enter your password"
          required
        >
      </div>
      <?php if ($challengeReady): ?>
        <input type="hidden" name="challengeToken" value="<?= e($challenge['token']) ?>">
        <div class="form-group">
          <label class="form-label" for="login-challenge">Human verification: <?= e($challenge['question']) ?></label>
          <input class="input" id="login-challenge" name="challengeAnswer" type="text" inputmode="numeric" autocomplete="off" placeholder="Your answer" required>
        </div>
      <?php else: ?>
        <div class="alert alert-error" role="alert">Human verification is temporarily unavailable. Please refresh this page.</div>
      <?php endif; ?>
      <button type="submit" class="btn btn-primary btn-block" style="margin-top: 6px;" <?= $challengeReady ? '' : 'disabled' ?>>Sign In</button>
    </form>

    <div class="auth-foot">
      Don't have an account? <a href="/signup">Create one now</a>
    </div>
  </div>
</div>
<?php
render_public_end($ctx);
