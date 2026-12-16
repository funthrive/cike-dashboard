// Icon identity is source-derived, unlike the display/aggregation appKey.
export function iconIdentity(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value && !/[\u0000-\u001f/\\]/.test(value) ? value.toLowerCase() : null;
}
