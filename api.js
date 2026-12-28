// Routing and schedules: Transitous (https://transitous.org/api/), free for open-source, non-commercial apps only.
// Bus positions: Open Bus Stride (https://open-bus-stride-api.hasadna.org.il), 13 to 20 minutes behind.
import { TRAIN, isMixed, inIsrael, placeParam, estimateDelay, stretchDelays } from './lib.js';

const TRANSITOUS = 'https://api.transitous.org/api/', STRIDE = 'https://open-bus-stride-api.hasadna.org.il/';
const MINUTE = 60000;

async function get(url, params, signal) {
  const timeout = AbortSignal.timeout(20000);
  const res = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}
const transit = (path, params, signal) => get(TRANSITOUS + path, { language: 'he', ...params }, signal);

export async function search(text, { signal }) {
  const found = await transit('v1/geocode', { text, place: '31.9,34.85', placeBias: 5, numResults: 20 }, signal);
  return found.filter(inIsrael).slice(0, 8).map(m => ({
    name: m.name, lat: m.lat, lon: m.lon,
    area: m.areas?.find(a => a.default)?.name ?? '',
    ...(m.type === 'STOP' && { stopId: m.id }),
  }));
}

const RAIL = { rail: ['RAIL', TRAIN], tram: ['TRAM,SUBWAY', /TRAM|SUBWAY/] };

export async function plan({ from, to, time, arriveBy, by }) {
  const ask = params => transit('v6/plan', { fromPlace: placeParam(from), toPlace: placeParam(to), time, arriveBy, numItineraries: 5, ...params });
  if (by === 'car' || by === 'bike') return (await ask({ directModes: by.toUpperCase(), transitModes: '', maxDirectTime: 6 * 3600 })).direct;
  if (by === 'bus') return (await ask({ transitModes: 'BUS,COACH' })).itineraries;
  // The nearest 8 to the asked time, in order.
  const nearest = found => found.sort((a, b) => a.startTime.localeCompare(b.startTime)).slice(...(arriveBy ? [-8] : [0, 8]));
  if (by === 'mixed') {
    // Asks for many, since most of what comes back can be buses alone.
    const { itineraries } = await ask({ transitModes: `BUS,COACH,${RAIL.rail[0]}`, numItineraries: 30 });
    return nearest(itineraries.filter(isMixed));
  }
  if (RAIL[by]) {
    // Buses that feed the train, plus the train alone with a longer walk, which the first search leaves out as slower.
    const [modes, isRail] = RAIL[by];
    const found = await Promise.all([
      ask({ transitModes: `BUS,COACH,${modes}`, numItineraries: 10 }),
      ask({ transitModes: modes, maxPreTransitTime: 2700, maxPostTransitTime: 2700 }),
    ]);
    const rides = found.flatMap(r => r.itineraries).filter(it => it.legs.some(l => isRail.test(l.mode)));
    return nearest([...new Map(rides.map(it => [it.startTime + it.endTime, it])).values()]);
  }
  const r = await ask();
  return [...r.direct, ...r.itineraries];
}

export const departures = (stopId, signal) => transit('v6/stoptimes', { stopId, n: 20 }, signal);

export const stopsIn = ({ north, south, east, west }, signal) =>
  transit('v6/map/stops', { max: `${north},${west}`, min: `${south},${east}` }, signal);

const siriRoutes = new Map(); // line ref to Stride's own route ids

async function positions(lineRefs, signal) {
  const missing = lineRefs.filter(r => !siriRoutes.has(r));
  if (missing.length) {
    missing.forEach(r => siriRoutes.set(r, []));
    try {
      for (const r of await get(`${STRIDE}siri_routes/list`, { line_refs: missing.join(), limit: 1000 }, signal)) siriRoutes.get(String(r.line_ref))?.push(r.id);
    } catch (e) { missing.forEach(r => siriRoutes.delete(r)); throw e; }
  }
  const ids = lineRefs.flatMap(r => siriRoutes.get(r));
  if (!ids.length) return [];
  return get(`${STRIDE}siri_vehicle_locations/list`, {
    siri_routes__ids: ids.join(), limit: 1000, order_by: 'recorded_at_time desc',
    recorded_at_time_from: new Date(Date.now() - 25 * MINUTE).toISOString(), recorded_at_time_to: new Date(Date.now() + MINUTE).toISOString(),
  }, signal);
}

/** Trip id to { stopTime, delay, age } for buses on their way to the stop. Starts in the past, to catch late buses. */
export async function liveDelays(stopId, signal) {
  const { stopTimes } = await transit('v6/stoptimes', { stopId, arriveBy: true, direction: 'LATER', fetchStops: true, n: 1, window: 50 * 60,
    time: new Date(Date.now() - 20 * MINUTE).toISOString() }, signal);
  const lineRef = s => s.routeId.split('_').at(-1);
  const key = (ref, start) => `${ref} ${Date.parse(start)}`;
  const latest = new Map();
  for (const v of await positions([...new Set(stopTimes.map(lineRef))], signal)) {
    const k = key(v.siri_route__line_ref, v.siri_ride__scheduled_start_time);
    if (!latest.has(k)) latest.set(k, v);
  }
  const buses = [];
  for (const s of stopTimes) {
    const start = s.previousStops?.[0]?.scheduledDeparture;
    const v = start && latest.get(key(lineRef(s), start));
    const at = v && Date.parse(v.recorded_at_time);
    const delay = v && estimateDelay([...s.previousStops, s.place], { lat: v.lat, lon: v.lon, at });
    if (delay != null) buses.push({ stopTime: s, at, delay, start: Date.parse(start), planned: Date.parse(s.place.scheduledArrival) });
  }
  const delays = stretchDelays(buses);
  return new Map(buses.map((b, i) => [b.stopTime.tripId, { stopTime: b.stopTime, delay: delays[i], age: Date.now() - b.at }]));
}
