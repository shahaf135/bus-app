import * as Leaflet from './vendor/leaflet.js';
import { decodePolyline, isStreet } from './lib.js';
import { stopsIn } from './api.js';

const INK = '#1c1d1a', SIGN = '#ffcb05';
const esri = name => `https://services.arcgisonline.com/ArcGIS/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`;
const BASES = { // drawn in order, so the names lie over the imagery
  'לוויין': ['World_Imagery', 'Reference/World_Transportation', 'Reference/World_Boundaries_and_Places'].map(esri),
  'מפה': ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
};
let base = 'לוויין'; // kept while moving between screens
let left = null; // where the map stood when a stop was opened from it, to return there

/** Draws the stops in view once the map is close enough. Tapping one opens its departures. */
function showStops(map) {
  const dots = Leaflet.layerGroup().addTo(map);
  let timer, request;
  const load = async () => {
    if (map.getZoom() < 15) return dots.clearLayers();
    const mine = request = new AbortController(), b = map.getBounds();
    try {
      const stops = await stopsIn({ north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() }, mine.signal);
      dots.clearLayers();
      for (const s of stops) Leaflet.marker([s.lat, s.lon], { icon: stopIcon(s), alt: s.name, title: s.name }).addTo(dots).on('click', () => {
        left = { hash: location.hash, center: map.getCenter(), zoom: map.getZoom() };
        location.hash = `#stop/${encodeURIComponent(s.stopId)}`;
      });
    } catch { /* The map stays usable without stops, and the next move tries again. */ }
  };
  map.on('moveend', () => { clearTimeout(timer); request?.abort(); timer = setTimeout(load, 400); });
  map.on('unload', () => { clearTimeout(timer); request?.abort(); });
}

/** Map with a satellite / street switch. Controls sit at the top because a panel may cover the bottom. */
export function createMap(el) {
  el.dir = 'ltr';
  const map = Leaflet.map(el, { zoomControl: false, attributionControl: false, renderer: Leaflet.canvas({ tolerance: 10 }) });
  const info = Leaflet.control({ position: 'topleft' });
  info.onAdd = () => Object.assign(document.createElement('a'), { className: 'info', href: '#about', textContent: 'i', ariaLabel: 'מקורות הנתונים והמפות' });
  info.addTo(map);
  const layers = Object.fromEntries(Object.entries(BASES).map(([name, urls]) => [name, Leaflet.layerGroup(urls.map(url => Leaflet.tileLayer(url, { maxZoom: 19 })))]));
  layers[base].addTo(map);
  Leaflet.control.layers(layers, null, { collapsed: false, position: 'topright' }).addTo(map);
  map.on('baselayerchange', e => { base = e.name; });
  showStops(map);
  return map;
}

export const addDot = (map, p, name, options) => Leaflet.circleMarker([p.lat, p.lon],
  { radius: 8, color: INK, weight: 3, fillColor: '#fff', fillOpacity: 1, ...options }).bindTooltip(Object.assign(document.createElement('span'), { textContent: name, dir: 'auto' })).addTo(map);

export const HERE = { fillColor: '#1a73e8', color: '#fff' };
export const DEST = { fillColor: '#d93025', color: '#fff', radius: 10 };
// The signs stand on their stop: the foot of the pole marks the place.
const sign = name => Leaflet.icon({ iconUrl: `stop-${name}.svg`, iconSize: [27, 36], iconAnchor: [13, 35] });
const BUS = sign('bus'), RAIL = sign('rail');
const stopIcon = s => s.modes?.length && !s.modes.some(m => m === 'BUS' || m === 'COACH') ? RAIL : BUS;

/** True once, when coming back from a stop that was opened from this screen's map. */
function restored(map) {
  if (left?.hash !== location.hash) return false;
  map.setView(left.center, left.zoom, { animate: false });
  left = null;
  return true;
}

/** Fits the places above whatever covers the bottom. Returns true if it went back to an earlier view instead. */
export function show(map, places, bottom = 0) {
  if (restored(map)) return true;
  map.fitBounds(places.map(p => [p.lat, p.lon]), { maxZoom: 16, paddingTopLeft: [32, 72], paddingBottomRight: [32, bottom + 32], animate: false });
}

export function drawRoute(map, it) {
  const all = [];
  for (const l of it.legs) {
    const pts = l.legGeometry?.points ? decodePolyline(l.legGeometry) : [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
    all.push(...pts);
    const walk = l.mode === 'WALK', dashArray = walk ? '1 10' : null;
    Leaflet.polyline(pts, { color: INK, weight: 8, dashArray }).addTo(map);
    Leaflet.polyline(pts, { color: walk ? '#fff' : SIGN, weight: 4, dashArray }).addTo(map);
    if (!isStreet(l)) for (const p of [l.from, l.to]) addDot(map, p, p.name, { radius: 6, weight: 2 });
  }
  if (!restored(map)) map.fitBounds(all, { paddingTopLeft: [24, 72], paddingBottomRight: [24, 24] });
}
