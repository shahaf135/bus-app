// Transitous (https://transitous.org/api/): free, open-source and non-commercial apps only.
import { inIsrael, placeParam, metersBetween } from './lib.js';

const BASE = 'https://api.transitous.org/api/';

async function get(path, params, signal) {
  const timeout = AbortSignal.timeout(20000);
  const res = await fetch(`${BASE}${path}?${new URLSearchParams({ language: 'he', ...params })}`,
    { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

export async function search(text, { stopsOnly, signal }) {
  const found = await get('v1/geocode', { text, place: '31.9,34.85', placeBias: 5, numResults: 20, ...(stopsOnly && { type: 'STOP' }) }, signal);
  return found.filter(inIsrael).slice(0, 8).map(m => ({
    name: m.name, lat: m.lat, lon: m.lon,
    area: m.areas?.find(a => a.default)?.name ?? '',
    ...(m.type === 'STOP' && { stopId: m.id }),
  }));
}

export async function plan({ from, to, time, arriveBy }) {
  const r = await get('v6/plan', { fromPlace: placeParam(from), toPlace: placeParam(to), time, arriveBy, numItineraries: 5 });
  return [...r.direct, ...r.itineraries];
}

export const departures = (stopId, signal) => get('v6/stoptimes', { stopId, n: 20 }, signal);

export async function nearbyStops(here) {
  const dLat = 0.006, dLon = 0.007; // about 650 m each way
  const stops = await get('v6/map/stops', {
    max: `${here.lat + dLat},${here.lon - dLon}`, min: `${here.lat - dLat},${here.lon + dLon}`,
  });
  return stops.map(s => ({ ...s, meters: metersBetween(here, s) })).sort((a, b) => a.meters - b.meters).slice(0, 15);
}
