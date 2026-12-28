import * as api from './api.js';
import { time, toLocalInput, fromLocalInput, dayLabel, duration, untilText, distance, decodePolyline, modeName, lineName, destination } from './lib.js';

const view = document.getElementById('view');
const trip = { from: null, to: null, when: 'now', at: '', results: null };
let leave = () => {}; // stops the current view's timers and requests

/** Builds an element. Children are set as text, so API strings never become markup. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in el && k !== 'role' && !k.startsWith('aria')) el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}

const plate = x => h('span', { className: 'plate' }, h('bdi', {}, lineName(x)));
const live = () => h('span', { className: 'live' }, 'בזמן אמת');
const message = (text, retry) => h('div', { className: 'message', role: 'status' }, h('p', {}, text),
  retry && h('button', { type: 'button', className: 'quiet', onclick: retry }, 'ניסיון נוסף'));
const failed = retry => message(navigator.onLine ? 'שירות הנתונים לא ענה' : 'אין חיבור לאינטרנט', retry);
const back = href => h('a', { className: 'back', href },
  chevron(), 'חזרה');

function chevron() {
  const t = document.createElement('template');
  t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
  return t.content.firstChild;
}

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no geolocation'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ name: 'המיקום שלי', lat: p.coords.latitude, lon: p.coords.longitude }),
      reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}
const NO_LOCATION = 'לא התקבל מיקום. אפשר לאשר גישה למיקום בהגדרות הדפדפן, או לחפש לפי שם';

/** Search field with suggestions. onPick gets a place, or null once the text no longer matches the pick. */
function placeField({ label, value, stopsOnly, withLocation, onPick }) {
  const list = h('ul', { className: 'suggestions', hidden: true });
  const note = h('p', { className: 'note', role: 'status' });
  const input = h('input', {
    id: `f-${label}`, type: 'text', autocomplete: 'off', enterKeyHint: 'search', value: value?.name ?? '',
    placeholder: stopsOnly ? 'שם תחנה או עיר' : 'כתובת, מקום או תחנה',
  });
  let timer, request;
  const close = () => { clearTimeout(timer); request?.abort(); list.hidden = true; list.replaceChildren(); };
  const pick = p => { close(); note.textContent = ''; input.value = p.name; onPick(p); };

  async function suggest() {
    const text = input.value.trim();
    if (text.length < 2) return;
    const mine = request = new AbortController();
    try {
      const found = await api.search(text, { stopsOnly, signal: mine.signal });
      if (mine.signal.aborted) return;
      note.textContent = found.length ? '' : 'לא נמצאו תוצאות';
      list.replaceChildren(...found.map(p => h('li', {}, h('button', { type: 'button', onclick: () => pick(p) },
        h('bdi', {}, p.name), h('small', {}, [p.stopId && 'תחנה', p.area].filter(Boolean).join(' · '))))));
      list.hidden = !found.length;
    } catch {
      if (!mine.signal.aborted) note.textContent = 'החיפוש לא הצליח, כדאי לנסות שוב';
    }
  }
  input.addEventListener('input', () => { close(); note.textContent = ''; onPick(null); timer = setTimeout(suggest, 300); });
  input.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  const locateButton = withLocation && h('button', { type: 'button', className: 'text', onclick: async () => {
    note.textContent = 'מאתר מיקום';
    try { pick(await locate()); } catch { note.textContent = NO_LOCATION; }
  } }, 'המיקום שלי');
  const el = h('div', { className: 'field' },
    h('div', { className: 'field-head' }, h('label', { htmlFor: input.id }, label), locateButton), input, note, list);
  el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) setTimeout(() => { if (!el.contains(document.activeElement)) list.hidden = true; }, 200); });
  input.addEventListener('focus', () => { list.hidden = !list.children.length; });
  return el;
}

function planView() {
  const error = h('p', { className: 'note', role: 'alert' });
  const at = h('input', { type: 'datetime-local', ariaLabel: 'תאריך ושעה', value: trip.at || toLocalInput(Date.now()), hidden: trip.when === 'now' });
  const when = h('select', { ariaLabel: 'מתי', onchange: () => { at.hidden = when.value === 'now'; } },
    [['now', 'יציאה עכשיו'], ['depart', 'יציאה בשעה'], ['arrive', 'הגעה עד']].map(([v, t]) => h('option', { value: v, selected: v === trip.when }, t)));
  const swap = h('button', { type: 'button', className: 'text', onclick: () => { [trip.from, trip.to] = [trip.to, trip.from]; render(); } }, 'החלפת כיוון');
  const form = h('form', { className: 'panel', onsubmit: e => {
    e.preventDefault();
    error.textContent = !trip.from ? 'יש לבחור מוצא מהרשימה' : !trip.to ? 'יש לבחור יעד מהרשימה'
      : when.value !== 'now' && !at.value ? 'יש לבחור תאריך ושעה' : '';
    if (error.textContent) return;
    Object.assign(trip, { when: when.value, at: at.value, results: null });
    location.hash = '#results';
  } },
    placeField({ label: 'מוצא', value: trip.from, withLocation: true, onPick: p => { trip.from = p; error.textContent = ''; } }),
    placeField({ label: 'יעד', value: trip.to, onPick: p => { trip.to = p; error.textContent = ''; } }),
    h('div', { className: 'when' }, when, at), error,
    h('button', { className: 'primary' }, 'חיפוש מסלול'), swap);
  view.append(h('h1', { tabIndex: -1 }, 'לאן נוסעים'), form, credits());
}

const credits = () => h('footer', {}, 'נתוני נסיעה: ', h('a', { href: 'https://transitous.org/sources/', target: '_blank', rel: 'noopener' }, 'Transitous'),
  ' · מפות וכתובות: ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'OpenStreetMap'),
  ' · ', h('a', { href: 'https://github.com/shahaf135/bus-app', target: '_blank', rel: 'noopener' }, 'קוד ויצירת קשר'));

async function resultsView() {
  if (!trip.from || !trip.to) return location.replace('#plan');
  const body = h('div', {}, trip.results ? null : message('מחפש מסלולים'));
  view.append(back('#plan'), h('h1', { tabIndex: -1 }, h('bdi', {}, trip.from.name), ' אל ', h('bdi', {}, trip.to.name)), body);
  let active = true;
  leave = () => { active = false; };
  if (!trip.results) {
    try {
      const results = await api.plan({ from: trip.from, to: trip.to, arriveBy: trip.when === 'arrive',
        time: trip.when === 'now' ? new Date().toISOString() : fromLocalInput(trip.at) });
      if (!active) return;
      trip.results = results;
    } catch { if (active) body.replaceChildren(failed(render)); return; }
  }
  const anyLive = trip.results.some(it => it.legs.some(l => l.realTime));
  body.replaceChildren(trip.results.length && !anyLive ? h('p', { className: 'sub' }, 'לפי לוח הזמנים המתוכנן, בלי עיכובים בזמן אמת') : '', trip.results.length
    ? h('ul', { className: 'cards' }, trip.results.map((it, i) => h('li', {}, resultCard(it, i))))
    : message('לא נמצאו נסיעות בשעה הזו. בשבת, בחג ובלילה רוב הקווים לא פועלים, ואפשר לנסות שעה אחרת'));
}

/** Drops transfers that need no walking. */
const shownLegs = it => it.legs.filter(l => l.mode !== 'WALK' || l.duration >= 60);

function resultCard(it, i) {
  const ride = it.legs.find(l => l.mode !== 'WALK');
  const date = dayLabel(it.startTime);
  return h('a', { className: 'card', href: `#trip/${i}` },
    h('div', { className: 'card-top' },
      h('strong', {}, h('bdi', { dir: 'ltr' }, `${time(it.startTime)} – ${time(it.endTime)}`)), h('span', {}, duration(it.duration))),
    h('div', { className: 'legs' }, shownLegs(it).map(l => l.mode === 'WALK'
      ? h('span', { className: 'walk' }, `הליכה ${duration(l.duration)}`) : plate(l))),
    h('p', {}, date && `${date} · `, ride ? ['עלייה ב-', h('bdi', {}, time(ride.startTime)), ' בתחנת ', h('bdi', {}, ride.from.name)] : 'כל הדרך ברגל', ' ', ride?.realTime && live()),
    it.legs.some(l => l.cancelled) && h('p', { className: 'bad' }, 'אחת הנסיעות בוטלה'));
}

function tripView(index) {
  const it = trip.results?.[index];
  if (!it) return location.replace('#plan');
  const mapEl = h('div', { className: 'map', role: 'img', ariaLabel: 'מפת המסלול' });
  view.append(back('#results'),
    h('h1', { tabIndex: -1 }, h('bdi', { dir: 'ltr' }, `${time(it.startTime)} – ${time(it.endTime)}`)),
    h('p', { className: 'sub' }, [dayLabel(it.startTime), duration(it.duration), it.transfers === 1 ? 'החלפה אחת' : it.transfers > 1 ? `${it.transfers} החלפות` : ''].filter(Boolean).join(' · ')),
    mapEl,
    h('ol', { className: 'route' }, shownLegs(it).map(legItem),
      h('li', { className: 'end' }, h('b', {}, time(it.endTime)), h('div', {}, h('strong', {}, h('bdi', {}, trip.to.name))))));
  drawMap(mapEl, it);
}

function legItem(l) {
  if (l.mode === 'WALK') return h('li', { className: 'on-foot' }, h('b', {}, time(l.startTime)),
    h('div', {}, `הליכה ${duration(l.duration)}`, l.distance ? ` · ${distance(l.distance)}` : ''));
  const between = l.intermediateStops ?? [];
  return h('li', {}, h('b', {}, time(l.startTime)), h('div', {},
    h('strong', {}, h('bdi', {}, l.from.name)),
    l.from.stopCode && h('small', {}, `תחנה ${l.from.stopCode}`),
    l.from.track && h('small', {}, `רציף ${l.from.track}`),
    h('p', {}, plate(l), ' ', destination(l) && ['לכיוון ', h('bdi', {}, destination(l))], ' ', l.realTime && live()),
    l.agencyName && h('small', {}, l.agencyName),
    l.cancelled && h('p', { className: 'bad' }, 'הנסיעה בוטלה'),
    l.alerts?.map(a => h('p', { className: 'bad' }, a.headerText)),
    between.length ? h('details', {}, h('summary', {}, `${between.length + 1} תחנות, ${duration(l.duration)}`),
      h('ul', {}, between.map(s => h('li', {}, h('bdi', {}, s.name))))) : h('small', {}, `תחנה אחת, ${duration(l.duration)}`),
    h('p', {}, 'ירידה ב-', h('bdi', {}, time(l.endTime)), ' בתחנת ', h('strong', {}, h('bdi', {}, l.to.name)))));
}

async function drawMap(el, it) {
  let map, gone = false;
  leave = () => { gone = true; map?.remove(); };
  const { default: Leaflet } = await import('./vendor/leaflet.js').then(m => ({ default: m.default ?? m }));
  if (gone) return;
  map = Leaflet.map(el, { zoomControl: false, scrollWheelZoom: false });
  Leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const all = [];
  for (const l of it.legs) {
    const pts = l.legGeometry?.points ? decodePolyline(l.legGeometry) : [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
    all.push(...pts);
    const walk = l.mode === 'WALK';
    Leaflet.polyline(pts, { color: '#1c1d1a', weight: walk ? 4 : 8, dashArray: walk ? '1 8' : null }).addTo(map);
    if (!walk) {
      Leaflet.polyline(pts, { color: '#ffcb05', weight: 4 }).addTo(map);
      for (const p of [l.from, l.to]) Leaflet.circleMarker([p.lat, p.lon], { radius: 6, color: '#1c1d1a', weight: 2, fillColor: '#fff', fillOpacity: 1 }).addTo(map);
    }
  }
  map.fitBounds(all, { padding: [24, 24] });
}

const openStop = s => { location.hash = `#stop/${encodeURIComponent(s.stopId)}`; };

function stopsView() {
  const results = h('div', {});
  async function nearby() {
    results.replaceChildren(message('מאתר מיקום'));
    let here;
    try { here = await locate(); } catch { return results.replaceChildren(message(NO_LOCATION)); }
    try {
      const stops = await api.nearbyStops(here);
      results.replaceChildren(stops.length ? h('ul', { className: 'rows' }, stops.map(s => h('li', {},
        h('a', { href: `#stop/${encodeURIComponent(s.stopId)}` },
          h('span', {}, h('bdi', {}, s.name), h('small', {}, s.stopCode ? `תחנה ${s.stopCode}` : modeName(s.modes?.[0]))),
          h('span', { className: 'num' }, distance(s.meters)))))) : message('אין תחנות במרחק הליכה קצר'));
    } catch { results.replaceChildren(failed(nearby)); }
  }
  view.append(h('h1', { tabIndex: -1 }, 'מתי מגיע האוטובוס'),
    h('div', { className: 'panel' }, placeField({ label: 'תחנה', stopsOnly: true, onPick: s => s && openStop(s) }),
      h('button', { type: 'button', className: 'primary', onclick: nearby }, 'תחנות לידי')), results, credits());
}

function stopView(stopId) {
  const title = h('h1', { tabIndex: -1 }, 'תחנה'), sub = h('p', { className: 'sub' }), body = h('div', {}, message('טוען זמנים'));
  view.append(back('#stops'), title, sub, body);
  const stop = new AbortController();
  let loaded = false;
  async function load() {
    try {
      const { place, stopTimes } = await api.departures(stopId, stop.signal);
      if (stop.signal.aborted) return;
      loaded = true;
      title.replaceChildren(h('bdi', {}, place.name));
      sub.textContent = [place.stopCode && `תחנה ${place.stopCode}`, `עודכן ב-${time(Date.now())}`].filter(Boolean).join(' · ');
      body.replaceChildren(stopTimes.length ? h('ul', { className: 'rows' }, stopTimes.map(departureRow)) : message('אין יציאות קרובות מהתחנה'));
    } catch {
      if (stop.signal.aborted) return;
      if (loaded) sub.textContent = 'העדכון האחרון לא הצליח, הזמנים עלולים להיות ישנים';
      else body.replaceChildren(failed(render));
    }
  }
  const refresh = () => { if (!document.hidden) load(); };
  const timer = setInterval(refresh, 30000);
  document.addEventListener('visibilitychange', refresh);
  leave = () => { stop.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  load();
}

function departureRow(s) {
  const at = s.place.departure ?? s.place.scheduledDeparture, off = s.cancelled || s.tripCancelled;
  return h('li', { className: off ? 'off' : '' }, plate(s),
    h('span', {}, h('bdi', {}, destination(s)), h('small', {}, [dayLabel(at), s.agencyName].filter(Boolean).join(' · '))),
    h('span', { className: 'num' }, off ? 'בוטל' : untilText(at), !off && (s.realTime ? live() : h('small', {}, 'לפי לוח זמנים'))));
}

function render() {
  leave(); leave = () => {};
  view.replaceChildren();
  const [name, arg] = (location.hash.slice(1) || 'plan').split('/');
  const isStops = name === 'stops' || name === 'stop';
  document.querySelectorAll('#tabs a').forEach((a, i) => { if (i === +isStops) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (name === 'results') resultsView();
  else if (name === 'trip') tripView(+arg);
  else if (name === 'stops') stopsView();
  else if (name === 'stop' && arg) stopView(decodeURIComponent(arg));
  else planView();
  scrollTo(0, 0);
}
addEventListener('hashchange', () => { render(); view.querySelector('h1')?.focus({ preventScroll: true }); });
render();
