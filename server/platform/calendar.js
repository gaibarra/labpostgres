// Calendar anniversaries retain the original day and commercial local time, including DST.
function parts(date, zone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(date)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
}
function localInstant(p, zone) {
  const target = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  let v = target;
  for (let i = 0; i < 5; i++) {
    const q = parts(v, zone);
    const delta = target - Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second);
    if (!delta) break;
    v += delta;
  }
  return new Date(v);
}
function anniversary(anchor, months, zone = 'America/Merida') {
  const p = parts(anchor, zone);
  const d = new Date(Date.UTC(p.year, p.month - 1 + months, 1));
  p.year = d.getUTCFullYear();
  p.month = d.getUTCMonth() + 1;
  p.day = Math.min(p.day, new Date(Date.UTC(p.year, p.month, 0)).getUTCDate());
  return localInstant(p, zone);
}
function monthRange(now, zone) {
  const p = parts(now, zone);
  const start = localInstant({
    ...p,
    day: 1,
    hour: 0,
    minute: 0,
    second: 0
  }, zone);
  return [start, anniversary(start, 1, zone)];
}
function cents(value) {
  const s = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('INVALID_AMOUNT');
  const [a, b = ''] = s.split('.');
  const n = Number(a) * 100 + Number(b.padEnd(2, '0'));
  if (!Number.isSafeInteger(n)) throw new Error('INVALID_AMOUNT');
  return n;
}
module.exports = {
  anniversary,
  monthRange,
  cents
};
