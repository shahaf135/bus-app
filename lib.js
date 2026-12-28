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
  WALK: 'הליכה', CAR: 'רכב', BIKE: 'אופניים', BUS: 'אוטובוס', COACH: 'אוטובוס', TRAM: 'רכבת קלה', SUBWAY: 'רכבת תחתית', FUNICULAR: 'רכבל תחתי',
  AERIAL_LIFT: 'רכבל', AREAL_LIFT: 'רכבל', CABLE_CAR: 'רכבל', FERRY: 'מעבורת',
};
export const modeName = mode => MODES[mode] ?? (/RAIL|SUBURBAN|METRO|LONG_DISTANCE/.test(mode) ? 'רכבת' : 'קו');
// Trains have no short name here, only a train number in the headsign.
export const TRAIN = /RAIL|SUBURBAN|LONG_DISTANCE/;
/** A route that rides both a bus and a train. */
export const isMixed = it => it.legs.some(l => /BUS|COACH/.test(l.mode)) && it.legs.some(l => TRAIN.test(l.mode));
export const isStreet = leg => ['WALK', 'BIKE', 'CAR'].includes(leg.mode);
// Line colour and the text on it, one for each ride. Green, orange and black are left out: they tell how far to trust a time.
const RIDES = [['#ffcb05', '#1c1d1a'], ['#1668d9', '#fff'], ['#c2257f', '#fff'], ['#0b7f95', '#fff'], ['#8a5a3c', '#fff']];
export const rideColors = (it, leg) => RIDES[Math.max(0, it.legs.filter(l => !isStreet(l)).indexOf(leg)) % RIDES.length];
export const lineName = x => x.routeShortName || [modeName(x.mode), /^\d+$/.test(x.headsign) && x.headsign].filter(Boolean).join(' ');

/** Value for the API's fromPlace / toPlace. */
export const placeParam = p => p.stopId ?? `${p.lat},${p.lon}`;

/** The feed writes "city_destination", and puts the train number in a train's headsign. */
export const destination = x => !x.headsign || /^\d+$/.test(x.headsign) ? x.tripTo?.name ?? '' : x.headsign.replace('_', ', ');

/** Adds a place, replacing one with the same name. Keeps coordinates only, because the feed's stop ids can change. */
export const addFavorite = (list, { name, lat, lon }) => [...list.filter(f => f.name !== name), { name, lat, lon }];

/**
 * How late a vehicle runs, in ms, from one position. Finds the stretch between two stops nearest to it
 * and compares the time of the position with the time the schedule puts the vehicle there.
 */
export function estimateDelay(stops, { lat, lon, at }) {
  const k = Math.cos(lat * Math.PI / 180), found = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = stops[i], b = stops[i + 1];
    const dx = (b.lon - a.lon) * k, dy = b.lat - a.lat, len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, ((lon - a.lon) * k * dx + (lat - a.lat) * dy) / len)) : 0;
    const from = Date.parse(a.scheduledDeparture ?? a.scheduledArrival), to = Date.parse(b.scheduledArrival ?? b.scheduledDeparture);
    const delay = at - (from + t * (to - from));
    found.push({
      meters: metersBetween({ lat, lon }, { lat: a.lat + t * dy, lon: a.lon + t * (b.lon - a.lon) }),
      delay: i === 0 && t === 0 ? Math.max(0, delay) : delay, // waiting at the first stop is not being early
    });
  }
  const nearest = Math.min(...found.map(f => f.meters));
  if (!(nearest < 700)) return null; // off the route, or already past the stop
  // Routes pass some streets twice. Of the stretches about as near, take the one that fits the schedule best.
  const { delay } = found.filter(f => f.meters < nearest + 100).reduce((a, b) => Math.abs(b.delay) < Math.abs(a.delay) ? b : a);
  return Math.abs(delay) < 3600000 ? delay : null;
}

/**
 * Expected delay at the stop for each { start, planned, at, delay }: the scheduled times of the first stop and
 * of this one, when the bus was seen, and what estimateDelay found. In traffic buses keep falling behind, so the rest of
 * each trip is stretched by the median pace of the buses heading here. On about 200 trips of one morning at four stops, estimates from
 * positions 14 to 19 minutes old had a median error of 2 to 3 minutes, against up to 10 for the timetable.
 */
export function stretchDelays(buses) {
  const reached = b => b.at - b.delay; // the point of the timetable where the bus was seen
  const paces = buses.filter(b => reached(b) - b.start > 300000).map(b => (b.at - b.start) / (reached(b) - b.start)).sort((a, b) => a - b);
  const pace = Math.min(1.6, Math.max(1, paces[paces.length >> 1] ?? 1));
  return buses.map(b => b.delay + Math.max(0, b.planned - reached(b)) * (pace - 1));
}

/** Departures with their expected time and how far to trust it: live, partial (estimate from an older position) or schedule. */
export function withLive(stopTimes, live, now = Date.now()) {
  const known = new Set(stopTimes.map(s => s.tripId));
  const late = [...live.values()].map(l => l.stopTime).filter(s => !known.has(s.tripId) && s.place.pickupType !== 'NOT_ALLOWED'
    && Date.parse(s.place.scheduledDeparture ?? s.place.scheduledArrival) < now);
  return [...late, ...stopTimes].map(s => {
    const l = live.get(s.tripId), planned = Date.parse(s.place.departure ?? s.place.scheduledDeparture ?? s.place.scheduledArrival);
    if (s.realTime || !l) return { s, at: planned, quality: s.realTime ? 'live' : 'schedule' };
    return { s, at: planned + l.delay, quality: l.age <= 180000 ? 'live' : 'partial' };
  }).filter(r => r.at >= now - 120000).sort((a, b) => a.at - b.at);
}

/** Streets along the way as { street, meters }. The router names streets but does not report turns. */
export function streets(steps = []) {
  const out = [];
  for (const { streetName: street, distance } of steps) {
    const last = out.at(-1);
    if (last && (!street || street === last.street)) last.meters += distance;
    else if (street) out.push({ street, meters: distance });
  }
  return out;
}
