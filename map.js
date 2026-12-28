import * as Leaflet from './vendor/leaflet.js';
import { decodePolyline, isStreet } from './lib.js';
import { stopsIn } from './api.js';
import { streetMap } from './street-map.js';

const INK = '#1c1d1a', SIGN = '#ffcb05';
const esri = name => `https://services.arcgisonline.com/ArcGIS/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`;
const SATELLITE = ['World_Imagery', 'Reference/World_Transportation', 'Reference/World_Boundaries_and_Places'].map(esri); // in order, so the names lie over the imagery
const tiles = urls => Leaflet.layerGroup(urls.map(url => Leaflet.tileLayer(url, { maxZoom: 19 })));
let base = 'מפה'; // kept while moving between screens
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
  const map = Leaflet.map(el, { zoomControl: false, attributionControl: false, maxZoom: 19, renderer: Leaflet.canvas({ tolerance: 10 }) });
  const info = Leaflet.control({ position: 'topleft' });
  info.onAdd = () => Object.assign(document.createElement('a'), { className: 'info', href: '#about', textContent: 'i', ariaLabel: 'מקורות הנתונים והמפות' });
  info.addTo(map);
  const street = Leaflet.layerGroup(), layers = { 'מפה': street, 'לוויין': tiles(SATELLITE) };
  streetMap().then(drawn => street.addLayer(drawn ?? tiles(['https://tile.openstreetmap.org/{z}/{x}/{y}.png'])));
  layers[base].addTo(map);
  Leaflet.control.layers(layers, null, { collapsed: false, position: 'topright' }).addTo(map);
  map.on('baselayerchange', e => { base = e.name; });
  showStops(map);
  return map;
}

export const addDot = (map, p, name, options) => Leaflet.circleMarker([p.lat, p.lon],
  { radius: 8, color: INK, weight: 3, fillColor: '#fff', fillOpacity: 1, ...options }).bindTooltip(Object.assign(document.createElement('span'), { textContent: name, dir: 'auto' })).addTo(map);

export const HERE = { fillColor: '#5b16f0', color: '#fff' };
/** The person's own place, with a cone towards where the phone points once the compass reports it. */
export const addMe = (map, p) => Leaflet.marker([p.lat, p.lon], { icon: Leaflet.divIcon({ className: 'me', html: '<i></i>', iconSize: [22, 22] }), alt: p.name, title: p.name, interactive: false, zIndexOffset: 1000 }).addTo(map);

const turned = e => {
  const north = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
  if (north == null) return;
  document.documentElement.style.setProperty('--heading', `${north + (screen.orientation?.angle ?? 0)}deg`);
  document.documentElement.classList.add('has-heading');
};
const COMPASS = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
addEventListener(COMPASS, turned);
/** An iPhone gives the compass only after asking, and lets a page ask only during a tap. */
export function askForCompass() {
  globalThis.DeviceOrientationEvent?.requestPermission?.().then(() => { removeEventListener(COMPASS, turned); addEventListener(COMPASS, turned); }, () => {});
}

export const DEST = { fillColor: '#d93025', color: '#fff', radius: 10 };
// The flags stand on their stop: the foot of the pole marks the place.
const sign = name => Leaflet.icon({ iconUrl: `stop-${name}.svg`, iconSize: [30, 40], iconAnchor: [5, 39] });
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
