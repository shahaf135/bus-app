import { maplibreGL } from './vendor/leaflet-maplibre-gl.js';

const { maplibregl } = globalThis;
const LAND = '#f0f0f0', GREEN = '#c5f0d6', PATH = '#8ccfb0', ROAD = '#cdd8e1', MAIN_ROAD = '#bccad4', TEXT = '#64809a';
const NAME = ['coalesce', ['get', 'name:he'], ['get', 'name']];

// Pins for places: colour, the glyph on a 24x24 grid, and the place classes that get it.
const PINS = {
  park: ['#17a673', 'M12 4l5 7h-3l4 5h-5v4h-2v-4H6l4-5H7z', ['park', 'garden', 'zoo', 'campsite', 'golf', 'picnic_site', 'playground', 'pitch', 'stadium', 'swimming', 'sports_centre', 'dog_park']],
  shop: ['#1698f2', 'M9 8V7a3 3 0 0 1 6 0v1h3l1 11H5L6 8zm1.500 0h3V7a1.500 1.500 0 0 0-3 0z', ['shop', 'grocery', 'clothing_store', 'alcohol_shop', 'hairdresser', 'laundry', 'furniture', 'bicycle']],
  food: ['#f28a1c', 'M7 4h1.300v5h1V4h1.300v5h1V4H13v6a3 3 0 0 1-2 2.800V20H9v-7.200A3 3 0 0 1 7 10zm8 0c2 1 3 3.500 3 6 0 2-.500 3-1.300 3.500V20h-1.700z', ['restaurant', 'cafe', 'fast_food', 'bar', 'beer', 'bakery', 'ice_cream']],
  health: ['#e5484d', 'M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5z', ['hospital', 'pharmacy', 'dentist', 'doctors', 'clinic', 'veterinary']],
  school: ['#8a63d2', 'M12 5l10 5-10 5L2 10zm-6 8.500l6 3 6-3V17l-6 3-6-3z', ['school', 'college', 'library', 'kindergarten', 'university']],
  culture: ['#d6409f', 'M12 4l2.400 5 5.600.700-4.100 3.800 1.100 5.500-5-2.700L7 19l1.100-5.500L4 9.700 9.600 9z', ['museum', 'theatre', 'cinema', 'art_gallery', 'attraction', 'castle', 'monument', 'music', 'lodging']],
  other: ['#7a93a8', 'M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0z', []],
};
const OWN_STOPS = ['bus', 'railway', 'entrance', 'ferry_terminal', 'aerialway', 'parking', 'bicycle_parking', 'gate', 'toilets', 'atm'];

function drawPin(name) {
  const [color, glyph] = PINS[name], k = 3, canvas = Object.assign(document.createElement('canvas'), { width: 30 * k, height: 36 * k });
  const c = canvas.getContext('2d');
  c.scale(k, k);
  c.shadowColor = 'rgb(0 0 0 / .35)'; c.shadowBlur = 2 * k; c.shadowOffsetY = k;
  c.fillStyle = '#fff';
  c.fill(new Path2D('M15 2a12 12 0 0 1 8.500 20.500L15 31l-8.500-8.500A12 12 0 0 1 15 2z'));
  c.shadowColor = 'transparent';
  c.fillStyle = color;
  c.fill(new Path2D('M5 14a10 10 0 1 0 20 0 10 10 0 1 0-20 0z'));
  c.translate(7.500, 6.500); c.scale(.625, .625);
  c.fillStyle = '#fff';
  c.fill(new Path2D(glyph), 'evenodd');
  return c.getImageData(0, 0, canvas.width, canvas.height);
}

const grow = (...stops) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops];
const classIs = (...names) => ['match', ['get', 'class'], names, true, false];
const road = (id, classes, color, ...width) => ({ id, type: 'line', source: 'map', 'source-layer': 'transportation', filter: classIs(...classes),
  layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': grow(...width) } });
const fill = (id, layer, color, filter) => ({ id, type: 'fill', source: 'map', 'source-layer': layer, ...(filter && { filter }), paint: { 'fill-color': color } });
const text = (id, layer, extra, layout, paint) => ({ id, type: 'symbol', source: 'map', 'source-layer': layer, ...extra,
  layout: { 'text-field': NAME, 'text-font': ['Plex'], 'text-size': 13, ...layout }, paint: { 'text-color': TEXT, 'text-halo-color': '#fff', 'text-halo-width': 1.5, ...paint } });

const STYLE = {
  version: 8, // no glyphs address, so the names are drawn with the app's own font
  sources: { map: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': LAND } },
    fill('green', 'landcover', GREEN, classIs('grass', 'wood')),
    fill('cemetery', 'landuse', GREEN, classIs('cemetery', 'pitch')),
    fill('sand', 'landcover', '#f3ecd9', classIs('sand')),
    fill('water', 'water', '#b8dcee'),
    { id: 'stream', type: 'line', source: 'map', 'source-layer': 'waterway', paint: { 'line-color': '#b8dcee', 'line-width': grow(10, .5, 18, 4) } },
    { ...road('path', ['path'], PATH, 13, .5, 18, 1.5), minzoom: 14, paint: { 'line-color': PATH, 'line-width': 1, 'line-dasharray': [4, 2] } },
    road('rail', ['rail', 'transit'], '#c9c4d6', 10, .5, 18, 2.5),
    { ...road('small', ['minor', 'service', 'track'], ROAD, 12, .5, 15, 2.5, 18, 12), minzoom: 12 },
    road('medium', ['tertiary', 'secondary'], ROAD, 9, .5, 15, 5, 18, 18),
    road('main', ['primary', 'trunk', 'motorway'], MAIN_ROAD, 6, .7, 15, 7, 18, 24),
    { id: 'border', type: 'line', source: 'map', 'source-layer': 'boundary', filter: ['==', ['get', 'admin_level'], 2], paint: { 'line-color': '#a9b4bd', 'line-width': 1, 'line-dasharray': [4, 2] } },
    text('road-name', 'transportation_name', { minzoom: 12, filter: classIs('minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk') }, { 'symbol-placement': 'line', 'symbol-spacing': 300 }),
    text('water-name', 'water_name', {}, {}, { 'text-color': '#4f8fb0' }),
    text('place', 'poi', { minzoom: 14, filter: ['all', ['has', 'name'], ['!', classIs(...OWN_STOPS)], ['<=', ['get', 'rank'], ['step', ['zoom'], 12, 15, 25, 16, 80, 17, 9999]]] }, {
      'icon-image': ['match', ['get', 'class'], ...Object.entries(PINS).filter(([, p]) => p[2].length).flatMap(([name, p]) => [p[2], name]), 'other'],
      'icon-anchor': 'bottom', 'icon-padding': 8, 'symbol-sort-key': ['get', 'rank'], 'text-max-width': 8, 'text-optional': true,
      'text-variable-anchor-offset': ['right', [-1.3, -1.3], 'left', [1.3, -1.3]],
    }),
    text('area', 'place', { minzoom: 12, maxzoom: 15, filter: classIs('suburb', 'neighbourhood', 'quarter', 'hamlet') }, { 'text-size': 14 }),
    text('town', 'place', { maxzoom: 15, filter: classIs('city', 'town', 'village') }, { 'text-font': ['Plex Semibold', 'Plex'], 'text-size': ['match', ['get', 'class'], 'city', 18, 'town', 15, 13], 'symbol-sort-key': ['get', 'rank'] }),
  ],
};

/** The street map drawn on the phone, or null where the browser cannot draw it. */
export async function streetMap() {
  if (!maplibregl || !document.createElement('canvas').getContext('webgl2')) return null;
  if (maplibregl.getRTLTextPluginStatus() === 'unavailable') maplibregl.setRTLTextPlugin(new URL('vendor/mapbox-gl-rtl-text.min.js', import.meta.url).href, false).catch(() => {});
  await Promise.allSettled([400, 600].map(w => document.fonts.load(`${w} 24px Plex`, 'אבa')));
  const layer = maplibreGL({ style: STYLE });
  layer.on('add', () => {
    const gl = layer.getMaplibreMap();
    gl.on('styleimagemissing', ({ id }) => { if (PINS[id] && !gl.hasImage(id)) gl.addImage(id, drawPin(id), { pixelRatio: 3 }); });
  });
  return layer;
}
