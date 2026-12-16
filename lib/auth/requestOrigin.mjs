function firstHeaderValue(value) {
  return value?.split(',', 1)[0]?.trim() || '';
}

function normalizedHttpOrigin(value) {
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(request) {
  const requestUrl = new URL(request.url);
  const allowedOrigins = new Set([requestUrl.origin]);
  const configuredOrigin = normalizedHttpOrigin(process.env.SHOP_PUBLIC_ORIGIN ?? '');
  if (configuredOrigin) allowedOrigins.add(configuredOrigin);
  const forwardedProtocol = firstHeaderValue(request.headers.get('x-forwarded-proto'));
  const effectiveProtocol = ['http', 'https'].includes(forwardedProtocol)
    ? forwardedProtocol
    : requestUrl.protocol.slice(0, -1);

  for (const header of ['host', 'x-forwarded-host']) {
    const host = firstHeaderValue(request.headers.get(header));
    if (!host) continue;
    const origin = normalizedHttpOrigin(`${effectiveProtocol}://${host}`);
    if (origin) allowedOrigins.add(origin);
  }

  const originHeader = request.headers.get('origin');
  if (originHeader !== null) {
    const suppliedOrigin = normalizedHttpOrigin(originHeader);
    if (suppliedOrigin) return allowedOrigins.has(suppliedOrigin);
    if (originHeader.trim().toLowerCase() !== 'null') return false;
  }

  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
  if (fetchSite) return fetchSite === 'same-origin';

  const referrerOrigin = normalizedHttpOrigin(request.headers.get('referer') ?? '');
  return referrerOrigin !== null && allowedOrigins.has(referrerOrigin);
}
