// Pure helpers, no DOM. Covered by lib.test.js.
export const TZ = 'Asia/Jerusalem';

const hm = new Intl.DateTimeFormat('he-IL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const day = new Intl.DateTimeFormat('he-IL', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'numeric' });
const wall = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'medium' });

export const time = iso => hm.format(new Date(iso));

/** Israel wall-clock time as YYYY-MM-DDTHH:MM, the value format of datetime-local. */
export const toLocalInput = ms => wall.format(ms).replace(' ', 'T').slice(0, 16);

/** Israel wall-clock time to a UTC ISO string, whatever zone the device is in. */
export function fromLocalInput(value) {
  const asUtc = Date.parse(value + 'Z');
  const offset = ms => Date.parse(wall.format(ms).replace(' ', 'T') + 'Z') - Math.floor(ms / 1000) * 1000;
  return new Date(asUtc - offset(asUtc - offset(asUtc))).toISOString();
}

/** Empty for today, otherwise the weekday and date. */
export const dayLabel = (iso, now = Date.now()) =>
  toLocalInput(new Date(iso)).slice(0, 10) === toLocalInput(now).slice(0, 10) ? '' : day.format(new Date(iso));

export function duration(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} דק׳`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שעות`;
}

export function untilText(iso, now = Date.now()) {
  const m = Math.floor((new Date(iso) - now) / 60000);
  if (m < 1) return 'עכשיו';
  return m < 60 ? `${m} דק׳` : time(iso);
}

export const distance = m => m < 1000 ? `${Math.round(m / 10) * 10} מ׳` : `${(m / 1000).toFixed(1)} ק״מ`;

export function metersBetween(a, b) {
  const r = Math.PI / 180;
  const x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r);
  return Math.hypot(x, (b.lat - a.lat) * r) * 6371000;
}

export const inIsrael = p => p.lat > 29.4 && p.lat < 33.4 && p.lon > 34.2 && p.lon < 35.95;

/** Google encoded polyline to [lat, lon] pairs. */
export function decodePolyline({ points, precision }) {
  const out = [], factor = 10 ** precision;
  let i = 0, lat = 0, lon = 0;
  const next = () => {
    // Multiplication, not <<: precision 7 longitudes overflow 32-bit shifts.
    let value = 0, scale = 1, byte;
    do { byte = points.charCodeAt(i++) - 63; value += (byte & 31) * scale; scale *= 32; } while (byte >= 32);
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  while (i < points.length) { lat += next(); lon += next(); out.push([lat / factor, lon / factor]); }
  return out;
}

const MODES = {
  WALK: 'הליכה', BUS: 'אוטובוס', COACH: 'אוטובוס', TRAM: 'רכבת קלה', SUBWAY: 'רכבת תחתית', FUNICULAR: 'רכבל תחתי',
  AERIAL_LIFT: 'רכבל', AREAL_LIFT: 'רכבל', CABLE_CAR: 'רכבל', FERRY: 'מעבורת',
};
export const modeName = mode => MODES[mode] ?? (/RAIL|SUBURBAN|METRO|LONG_DISTANCE/.test(mode) ? 'רכבת' : 'קו');
// Trains have no short name here, only a train number in the headsign.
export const lineName = x => x.routeShortName || [modeName(x.mode), /^\d+$/.test(x.headsign) && x.headsign].filter(Boolean).join(' ');

/** Value for the API's fromPlace / toPlace. */
export const placeParam = p => p.stopId ?? `${p.lat},${p.lon}`;

/** The feed writes "city_destination", and puts the train number in a train's headsign. */
export const destination = x => !x.headsign || /^\d+$/.test(x.headsign) ? x.tripTo?.name ?? '' : x.headsign.replace('_', ', ');
