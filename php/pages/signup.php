<?php
declare(strict_types=1);

check_maintenance_gate();
$ctx = app_context();
if ($ctx['auth'] !== null) {
    redirect('/dashboard');
}

$errorMsg = '';
$nameVal = '';
$usernameVal = '';
$emailVal = '';
$challengeRes = api_request('GET', '/api/human-challenge', null, false, 4);
$challenge = is_array($challengeRes['data']['challenge'] ?? null) ? $challengeRes['data']['challenge'] : [];
$challengeReady = !empty($challenge['question']) && !empty($challenge['token']);

if (is_post()) {
    $nameVal = trim((string)($_POST['name'] ?? ''));
    $usernameVal = trim((string)($_POST['username'] ?? ''));
    $emailVal = trim((string)($_POST['email'] ?? ''));
    $password = (string)($_POST['password'] ?? '');

    if ($usernameVal === '' || strlen($password) < 8) {
        $errorMsg = 'Username is required and password must be at least 8 characters.';
    } else {
        $res = api_request('POST', '/api/register', [
            'name' => $nameVal,
            'username' => $usernameVal,
            'email' => $emailVal,
            'password' => $password,
            'challengeToken' => (string)($_POST['challengeToken'] ?? ''),
            'challengeAnswer' => (string)($_POST['challengeAnswer'] ?? ''),
        ], true, 10);

        if ($res['ok']) {
            set_flash('Account created! Welcome to ' . $ctx['brand']['appName'] . '.', 'success');
            redirect('/dashboard');
        } else {
            $errorMsg = (string)($res['error'] ?: 'Could not create account.');
        }
    }
}

render_public_start('Create Account', $ctx, '/signup');
?>
<div class="auth-wrap">
  <div class="auth-card">
    <div class="auth-head">
      <img src="<?= e(brand_logo_src($ctx['brand'])) ?>" alt="<?= e($ctx['brand']['appName']) ?>" width="44" height="44">
      <h1>Create an account</h1>
      <p>Start checking numbers with your own private workspace.</p>
    </div>

    <?php if ($errorMsg !== ''): ?>
      <div class="alert alert-error" role="alert">
        <span><?= e($errorMsg) ?></span>
      </div>
    <?php endif; ?>

    <form method="POST" action="/signup" novalidate>
      <div class="form-group">
        <label class="form-label" for="reg-name">Display Name (optional)</label>
        <input
          class="input"
          id="reg-name"
          name="name"
          type="text"
          autocomplete="name"
          value="<?= e($nameVal) ?>"
          placeholder="Your name"
        >
      </div>
      <div class="form-group">
        <label class="form-label" for="reg-username">Username</label>
        <input
          class="input"
          id="reg-username"
          name="username"
          type="text"
          autocomplete="username"
          value="<?= e($usernameVal) ?>"
          placeholder="e.g. john_doe"
          required
        >
      </div>
      <div class="form-group">
        <label class="form-label" for="reg-email">Email (optional)</label>
        <input
          class="input"
          id="reg-email"
          name="email"
          type="email"
          autocomplete="email"
          value="<?= e($emailVal) ?>"
          placeholder="you@example.com"
        >
      </div>
      <div class="form-group">
        <label class="form-label" for="reg-password">Password (min 8 characters)</label>
        <input
          class="input"
          id="reg-password"
          name="password"
          type="password"
          autocomplete="new-password"
          placeholder="Choose a strong password"
          minlength="8"
          required
        >
      </div>
      <?php if ($challengeReady): ?>
        <input type="hidden" name="challengeToken" value="<?= e($challenge['token']) ?>">
        <div class="form-group">
          <label class="form-label" for="reg-challenge">Human verification: <?= e($challenge['question']) ?></label>
          <input class="input" id="reg-challenge" name="challengeAnswer" type="text" inputmode="numeric" autocomplete="off" placeholder="Your answer" required>
        </div>
      <?php else: ?>
        <div class="alert alert-error" role="alert">Human verification is temporarily unavailable. Please refresh this page.</div>
      <?php endif; ?>
      <button type="submit" class="btn btn-primary btn-block" style="margin-top: 6px;" <?= $challengeReady ? '' : 'disabled' ?>>Create Account</button>
    </form>

    <div class="auth-foot">
      Already have an account? <a href="/login">Sign in</a>
    </div>
  </div>
</div>
<?php
render_public_end($ctx);
