<?php
declare(strict_types=1);

ob_start();
require_once __DIR__ . '/includes/bootstrap.php';
require_once __DIR__ . '/includes/layout.php';

$rawPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$path = rtrim($rawPath, '/');
if ($path === '') {
    $path = '/';
}

if ($path === '/status') {
    redirect('/');
}

if ($path === '/status.rss') {
    require __DIR__ . '/pages/status_rss.php';
    exit;
}

if ($path === '/') {
    $activeRoute = '/status';
    require __DIR__ . '/pages/status.php';
    exit;
}

// Links from the status portal open in the standalone WS Checker application.
$wsPaths = [
    '/login', '/signup', '/register', '/dashboard', '/checker', '/sessions',
    '/history', '/lists', '/profile', '/docs', '/tickets', '/admin',
    '/admin-user', '/vouchers', '/proxies', '/audit',
];
if (in_array($path, $wsPaths, true)) {
    $query = !empty($_SERVER['QUERY_STRING']) ? ('?' . $_SERVER['QUERY_STRING']) : '';
    redirect(ws_checker_origin() . $path . $query, 302);
}

render_http_error(404, 'Page Not Found', 'The requested page does not exist.');
