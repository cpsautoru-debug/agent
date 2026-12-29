<?php
/**
 * Optional server-side sender for the EXISTING Autosklad63 durable order/outbox.
 * Do not call from public JavaScript or before primary save. No automatic installation.
 * A failed delivery must remain in the existing local outbox; never roll back the lead.
 */
function ceh_send_saved_quick_order(array $saved, string $ruOrigin, string $secret): bool {
    $parts = parse_url($ruOrigin);
    if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host']) ||
        isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment']) ||
        !empty($parts['path']) || !preg_match('/^[A-Za-z0-9_-]{32,160}$/D', $secret)) return false;
    $stableId = (string)($saved['id'] ?? '');
    $vehicle = trim((string)($saved['car'] ?? ''));
    $phone = trim((string)($saved['phone'] ?? ''));
    $consent = $saved['consent'] ?? false;
    if (!preg_match('/^[A-Za-z0-9_.:-]{1,160}$/D', $stableId) || $vehicle === '' || $phone === '' ||
        !in_array($consent, [true, 1, '1', 'on', 'yes', 'true'], true) || trim((string)($saved['website'] ?? '')) !== '') return false;
    $payload = [
        'externalId' => $stableId, 'car' => $vehicle, 'phone' => $phone,
        'name' => (string)($saved['name'] ?? ''), 'note' => (string)($saved['note'] ?? ''),
        'form' => (string)($saved['form'] ?? 'quick-order'), 'consent' => true,
        'sourcePageUrl' => 'https://autosklad63.ru/quick-order/'
    ];
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if (!is_string($body) || strlen($body) > 24000 || !function_exists('curl_init')) return false;
    $curl = curl_init($ruOrigin . '/api/ceh/crm-webhook/autosklad63/' . $secret);
    if ($curl === false) return false;
    curl_setopt_array($curl, [
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT_MS => 1500, CURLOPT_TIMEOUT_MS => 4500,
        CURLOPT_SSL_VERIFYHOST => 2, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS
    ]);
    $response = curl_exec($curl); $status = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE); curl_close($curl);
    if ($status !== 200 || !is_string($response)) return false;
    $ack = json_decode($response, true);
    return is_array($ack) && ($ack['accepted'] ?? false) === true;
}
