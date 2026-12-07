<?php
declare(strict_types=1);

header('Content-Type: application/rss+xml; charset=utf-8');
header('Cache-Control: public, max-age=60');
$ctx = app_context();
$pub = $ctx['publicStatus'] ?? [];
$incidents = is_array($pub['incidents'] ?? null) ? $pub['incidents'] : [];
$status = (string)($pub['status'] ?? 'unknown');
$base = status_origin();

function rss_text(string $value): string
{
    return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

echo '<?xml version="1.0" encoding="UTF-8"?>', "\n";
?>
<rss version="2.0">
  <channel>
    <title>WS Checker System Status</title>
    <link><?= rss_text($base) ?></link>
    <description>Current platform status: <?= rss_text(str_replace('_', ' ', $status)) ?></description>
    <language>en</language>
    <lastBuildDate><?= rss_text(gmdate('D, d M Y H:i:s')) ?> GMT</lastBuildDate>
    <?php foreach (array_slice($incidents, 0, 50) as $incident): ?>
      <?php foreach (array_slice((array)($incident['updates'] ?? []), 0, 20) as $update): ?>
    <item>
      <title><?= rss_text((string)($incident['title'] ?? 'Incident') . ' — ' . (string)($update['status'] ?? 'update')) ?></title>
      <link><?= rss_text($base) ?></link>
      <guid isPermaLink="false"><?= rss_text((string)($incident['id'] ?? '') . '-' . (string)($update['ts'] ?? '')) ?></guid>
      <pubDate><?= rss_text(gmdate('D, d M Y H:i:s', strtotime((string)($update['ts'] ?? '')) ?: time())) ?> GMT</pubDate>
      <description><?= rss_text((string)($update['message'] ?? '')) ?></description>
    </item>
      <?php endforeach; ?>
    <?php endforeach; ?>
  </channel>
</rss>
