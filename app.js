import * as api from './api.js';
import { createMap, addDot, show, drawRoute, HERE, DEST } from './map.js';
import { time, toLocalInput, fromLocalInput, dayLabel, duration, untilText, distance, modeName, lineName, metersBetween, destination, addFavorite, isStreet, streets, withLive } from './lib.js';

const view = document.getElementById('view');
const trip = { from: null, to: null, by: 'all', when: 'now', at: '', results: null };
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
const QUALITY = { live: 'בזמן אמת', partial: 'הערכה', schedule: 'לפי לוח זמנים' };
const quality = q => h('span', { className: `quality ${q}` }, QUALITY[q]);
const message = (text, retry) => h('div', { className: 'message', role: 'status' }, h('p', {}, text),
  retry && h('button', { type: 'button', className: 'quiet', onclick: retry }, 'ניסיון נוסף'));
const failed = retry => message(navigator.onLine ? 'שירות הנתונים לא ענה' : 'אין חיבור לאינטרנט', retry);
// Goes back in history, so the previous screen returns as it was. The link serves pages opened directly.
const back = href => h('a', { className: 'back', href, onclick: e => { if (history.length > 1) { e.preventDefault(); history.back(); } } },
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
function placeField({ label, value, stopsOnly, withLocation, extra, onPick }) {
  const list = h('ul', { className: 'suggestions', hidden: true });
  const note = h('p', { className: 'note', role: 'status' });
  const input = h('input', {
    id: `f-${label}`, type: 'text', autocomplete: 'off', enterKeyHint: 'search', value: value?.name ?? '',
    placeholder: stopsOnly ? 'שם תחנה או עיר' : 'כתובת, מקום או תחנה',
  });
  let timer, request;
  const close = () => { clearTimeout(timer); request?.abort(); list.hidden = true; list.replaceChildren(); };
  const pick = p => { close(); view.classList.remove('typing'); note.textContent = ''; input.value = p.name; onPick(p); };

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
    h('div', { className: 'field-head' }, h('label', { htmlFor: input.id }, label), locateButton, extra), input, note, list);
  el.addEventListener('focusout', e => { if (!el.contains(e.relatedTarget)) setTimeout(() => { if (!el.contains(document.activeElement)) { list.hidden = true; view.classList.remove('typing'); } }, 200); });
  input.addEventListener('focus', () => { list.hidden = !list.children.length; view.classList.add('typing'); });
  return el;
}

const FAVORITES = 'favorites';
function favorites() {
  try { const saved = JSON.parse(localStorage.getItem(FAVORITES)); return Array.isArray(saved) ? saved : []; } catch { return []; }
}
function storeFavorites(list) {
  try { localStorage.setItem(FAVORITES, JSON.stringify(list)); } catch { alert('הדפדפן חוסם שמירה, ולכן המקום לא נשמר'); }
  render();
}

function favoritesRow() {
  const saved = favorites();
  return saved.length > 0 && h('ul', { className: 'favorites', ariaLabel: 'מקומות מועדפים' }, saved.map(f => h('li', {},
    h('button', { type: 'button', onclick: async () => {
      trip.to = f;
      if (!trip.from) await locate().then(p => { trip.from ??= p; }, () => {});
      if (view.querySelector('.favorites')) { render(); view.querySelector('.primary').focus(); }
    } }, h('bdi', {}, f.name)),
    h('button', { type: 'button', className: 'remove', ariaLabel: `הסרת ${f.name} מהמועדפים`, onclick: () => {
      if (confirm(`להסיר את ${f.name} מהמועדפים?`)) storeFavorites(favorites().filter(x => x.name !== f.name));
    } }, '×'))));
}

const BY = { all: 'כל הקווים', bus: 'אוטובוס', rail: 'רכבת', tram: 'רכבת קלה', car: 'רכב', bike: 'אופניים' };

function planView() {
  const error = h('p', { className: 'note', role: 'alert' });
  const at = h('input', { type: 'datetime-local', ariaLabel: 'תאריך ושעה', value: trip.at || toLocalInput(Date.now()), hidden: trip.when === 'now', onchange: () => { trip.at = at.value; } });
  const when = h('select', { ariaLabel: 'מתי', onchange: () => { trip.when = when.value; at.hidden = when.value === 'now'; } },
    [['now', 'יציאה עכשיו'], ['depart', 'יציאה בשעה'], ['arrive', 'הגעה עד']].map(([v, t]) => h('option', { value: v, selected: v === trip.when }, t)));
  const by = h('select', { ariaLabel: 'אמצעי נסיעה', onchange: () => { trip.by = by.value; } },
    Object.entries(BY).map(([v, t]) => h('option', { value: v, selected: v === trip.by }, t)));
  const swap = h('button', { type: 'button', className: 'text', onclick: () => { [trip.from, trip.to] = [trip.to, trip.from]; render(); } }, 'החלפת כיוון');
  const save = h('button', { type: 'button', className: 'text', onclick: () => {
    const name = prompt('שם למקום, למשל בית או עבודה', trip.to.name)?.trim().slice(0, 40);
    if (name) { trip.to = { ...trip.to, name }; storeFavorites(addFavorite(favorites(), trip.to)); }
  } }, 'שמירה במועדפים');
  const mapEl = h('div', { className: 'backdrop' });
  const picked = () => {
    error.textContent = '';
    save.hidden = !trip.to || favorites().some(f => f.name === trip.to.name);
    showPlaces();
  };
  const form = h('form', { className: 'panel', onsubmit: e => {
    e.preventDefault();
    error.textContent = !trip.from ? 'יש לבחור מוצא מהרשימה' : !trip.to ? 'יש לבחור יעד מהרשימה'
      : when.value !== 'now' && !at.value ? 'יש לבחור תאריך ושעה' : '';
    if (error.textContent) return;
    Object.assign(trip, { when: when.value, at: at.value, results: null });
    location.hash = '#results';
  } },
    h('header', {}, h('img', { src: 'icon-bus.png', alt: '', width: 32, height: 32 }), h('h1', { tabIndex: -1 }, 'לאן נוסעים')), favoritesRow(),
    placeField({ label: 'מוצא', value: trip.from, withLocation: true, onPick: p => { trip.from = p; picked(); } }),
    placeField({ label: 'יעד', value: trip.to, extra: [save, swap], onPick: p => { trip.to = p; picked(); } }),
    h('div', { className: 'when' }, by, when, at), error,
    h('button', { className: 'primary' }, 'חיפוש מסלול'));
  view.classList.add('over-map');
  view.append(mapEl, form);

  const map = createMap(mapEl);
  let dots = [];
  // The panel covers the lower part of the map, so keep the places above it.
  const covered = () => mapEl.offsetHeight - Math.max(form.offsetTop, 160);
  function showPlaces() {
    dots.forEach(d => d.remove());
    const places = [trip.from, trip.to].filter(Boolean);
    dots = places.map(p => addDot(map, p, p.name, p === trip.to ? DEST : HERE));
    if (places.length) show(map, places, covered());
  }
  const returned = show(map, [{ lat: 32.12, lon: 34.75 }, { lat: 32.02, lon: 34.85 }], covered());
  picked();
  // Opening the app, or coming back to it, asks for the location, so the map starts where the person is.
  const findMe = move => {
    if (document.hidden || trip.from || trip.to) return;
    locate().then(here => {
      if (!mapEl.isConnected || trip.from || trip.to) return;
      dots.forEach(d => d.remove());
      dots = [addDot(map, here, here.name, HERE)];
      if (move) show(map, [here], covered());
    }, () => { if (mapEl.isConnected && !trip.from) error.textContent = NO_LOCATION; });
  };
  const reopened = () => findMe(true);
  document.addEventListener('visibilitychange', reopened);
  leave = () => { document.removeEventListener('visibilitychange', reopened); map.remove(); };
  findMe(!returned);
}

// The licences of the data and the maps require these credits. They open from the info button on every map.
function aboutView() {
  const link = (text, href) => h('li', {}, h('a', { href, target: '_blank', rel: 'noopener' }, text));
  view.append(back('#plan'), h('h1', { tabIndex: -1 }, 'מקורות ויצירת קשר'), h('ul', { className: 'about' },
    link('נתוני נסיעה: Transitous', 'https://transitous.org/sources/'),
    link('מפות וכתובות: © OpenStreetMap', 'https://www.openstreetmap.org/copyright'),
    link('מיקומי אוטובוסים: תחבורה ציבורית פתוחה', 'https://open-bus-map-search.hasadna.org.il/'),
    link('תצלומי לוויין: Esri, Vantor, Earthstar Geographics, HERE, Garmin, GIS User Community', 'https://www.esri.com/'),
    link('קוד ויצירת קשר', 'https://github.com/shahaf135/bus-app')));
}

async function resultsView() {
  if (!trip.from || !trip.to) return location.replace('#plan');
  const body = h('div', {}, trip.results ? null : message('מחפש מסלולים'));
  view.append(back('#plan'), h('h1', { tabIndex: -1 }, h('bdi', {}, trip.from.name), ' אל ', h('bdi', {}, trip.to.name)), body);
  let active = true;
  leave = () => { active = false; };
  if (!trip.results) {
    try {
      const results = await api.plan({ from: trip.from, to: trip.to, arriveBy: trip.when === 'arrive', by: trip.by,
        time: trip.when === 'now' ? new Date().toISOString() : fromLocalInput(trip.at) });
      if (!active) return;
      trip.results = results;
    } catch { if (active) body.replaceChildren(failed(render)); return; }
  }
  const street = trip.by === 'car' || trip.by === 'bike';
  body.replaceChildren(trip.by === 'car' && trip.results.length ? h('p', { className: 'sub' }, 'זמן הנסיעה לא כולל עומסי תנועה') : '', trip.results.length
    ? h('ul', { className: 'cards' }, trip.results.map((it, i) => h('li', {}, resultCard(it, i))))
    : message(street ? 'לא נמצא מסלול בין שני המקומות'
      : `לא נמצאו נסיעות${trip.by === 'all' ? '' : ` ב${BY[trip.by]}`} בשעה הזו. אפשר לנסות שעה אחרת או אמצעי נסיעה אחר`));
}

/** Drops transfers that need no walking. */
const shownLegs = it => it.legs.filter(l => l.mode !== 'WALK' || l.duration >= 60);

function resultCard(it, i) {
  const ride = it.legs.find(l => !isStreet(l)), main = it.legs.find(l => l.mode === 'CAR' || l.mode === 'BIKE');
  const date = dayLabel(it.startTime);
  return h('a', { className: 'card', href: `#trip/${i}` },
    h('div', { className: 'card-top' },
      h('strong', {}, h('bdi', { dir: 'ltr' }, `${time(it.startTime)} – ${time(it.endTime)}`)), h('span', {}, duration(it.duration))),
    h('div', { className: 'legs' }, shownLegs(it).map(l => isStreet(l)
      ? h('span', { className: 'walk' }, `${modeName(l.mode)} ${duration(l.duration)}`) : plate(l))),
    h('p', {}, date && `${date} · `, ride ? ['עלייה ב-', h('bdi', {}, time(ride.startTime)), ' בתחנת ', h('bdi', {}, ride.from.name), ' ', quality(ride.realTime ? 'live' : 'schedule')]
      : main ? distance(main.distance) : 'כל הדרך ברגל'),
    it.legs.some(l => l.cancelled) && h('p', { className: 'bad' }, 'אחת הנסיעות בוטלה'));
}

function tripView(index) {
  const it = trip.results?.[index];
  if (!it) return location.replace('#plan');
  const mapEl = h('div', { className: 'map', role: 'group', ariaLabel: 'מפת המסלול' });
  view.append(back('#results'),
    h('h1', { tabIndex: -1 }, h('bdi', { dir: 'ltr' }, `${time(it.startTime)} – ${time(it.endTime)}`)),
    h('p', { className: 'sub' }, [dayLabel(it.startTime), duration(it.duration), it.transfers === 1 ? 'החלפה אחת' : it.transfers > 1 ? `${it.transfers} החלפות` : ''].filter(Boolean).join(' · ')),
    mapEl,
    h('ol', { className: 'route' }, shownLegs(it).map(legItem),
      h('li', { className: 'end' }, h('b', {}, time(it.endTime)), h('div', {}, h('strong', {}, h('bdi', {}, trip.to.name))))));
  const map = createMap(mapEl);
  leave = () => map.remove();
  drawRoute(map, it);
}

function legItem(l) {
  if (isStreet(l)) return h('li', { className: l.mode === 'WALK' ? 'on-foot' : '' }, h('b', {}, time(l.startTime)),
    h('div', {}, h('span', {}, `${modeName(l.mode)} ${duration(l.duration)}`, l.distance ? ` · ${distance(l.distance)}` : ''),
      l.mode === 'CAR' && h('a', { className: 'primary', target: '_blank', rel: 'noopener', href: `https://waze.com/ul?ll=${l.to.lat},${l.to.lon}&navigate=yes` }, 'ניווט ב-Waze'),
      l.mode !== 'WALK' && l.steps?.length > 0 && h('details', {}, h('summary', {}, 'הרחובות בדרך'),
        h('ol', {}, streets(l.steps).map(d => h('li', {}, h('bdi', {}, d.street), ` · ${distance(d.meters)}`))))));
  const between = l.intermediateStops ?? [];
  return h('li', {}, h('b', {}, time(l.startTime)), h('div', {},
    l.from.stopId ? h('a', { href: `#stop/${encodeURIComponent(l.from.stopId)}` }, h('strong', {}, h('bdi', {}, l.from.name))) : h('strong', {}, h('bdi', {}, l.from.name)),
    l.from.stopCode && h('small', {}, `תחנה ${l.from.stopCode}`),
    l.from.track && h('small', {}, `רציף ${l.from.track}`),
    h('p', {}, plate(l), ' ', destination(l) && ['לכיוון ', h('bdi', {}, destination(l))], ' ', quality(l.realTime ? 'live' : 'schedule')),
    l.agencyName && h('small', {}, l.agencyName),
    l.cancelled && h('p', { className: 'bad' }, 'הנסיעה בוטלה'),
    l.alerts?.map(a => h('p', { className: 'bad' }, a.headerText)),
    between.length ? h('details', {}, h('summary', {}, `${between.length + 1} תחנות, ${duration(l.duration)}`),
      h('ul', {}, between.map(s => h('li', {}, h('bdi', {}, s.name))))) : h('small', {}, `תחנה אחת, ${duration(l.duration)}`),
    h('p', {}, 'ירידה ב-', h('bdi', {}, time(l.endTime)), ' בתחנת ', h('strong', {}, h('bdi', {}, l.to.name)))));
}

const openStop = s => { location.hash = `#stop/${encodeURIComponent(s.stopId)}`; };

let nearHere = null; // the last "near me" position, so returning from a stop shows the list again

function stopsView() {
  const results = h('div', {});
  let map;
  leave = () => map?.remove();
  async function nearby(known) {
    map?.remove(); map = null;
    results.replaceChildren(message('מאתר מיקום'));
    let here = known;
    try { here ??= await locate(); } catch { return results.replaceChildren(message(NO_LOCATION)); }
    if (!results.isConnected) return;
    nearHere = here;
    const mapEl = h('div', { className: 'map', role: 'group', ariaLabel: 'מפת התחנות' }), list = h('div', {}, message('טוען תחנות'));
    results.replaceChildren(mapEl, list);
    map = createMap(mapEl);
    addDot(map, here, here.name, HERE);
    show(map, [here]);
    try {
      const stops = await nearbyStops(here);
      list.replaceChildren(stops.length ? h('ul', { className: 'rows' }, stops.map(s => h('li', {},
        h('a', { href: `#stop/${encodeURIComponent(s.stopId)}` },
          h('span', {}, h('bdi', {}, s.name), h('small', {}, s.stopCode ? `תחנה ${s.stopCode}` : modeName(s.modes?.[0]))),
          h('span', { className: 'num' }, distance(s.meters)))))) : message('אין תחנות במרחק הליכה קצר'));
    } catch { list.replaceChildren(failed(() => nearby(here))); }
  }
  view.append(h('h1', { tabIndex: -1 }, 'מתי מגיע האוטובוס'),
    h('div', { className: 'panel' }, placeField({ label: 'תחנה', stopsOnly: true, onPick: s => s && openStop(s) }),
      h('button', { type: 'button', className: 'primary', onclick: () => nearby() }, 'תחנות לידי')), results);
  if (nearHere) nearby(nearHere);
}

async function nearbyStops(here) {
  const dLat = 0.006, dLon = 0.007; // about 650 m each way
  const stops = await api.stopsIn({ north: here.lat + dLat, south: here.lat - dLat, east: here.lon + dLon, west: here.lon - dLon });
  return stops.map(s => ({ ...s, meters: metersBetween(here, s) })).sort((a, b) => a.meters - b.meters).slice(0, 15);
}

function stopView(stopId) {
  const title = h('h1', { tabIndex: -1 }, 'תחנה'), sub = h('p', { className: 'sub' }), body = h('div', {}, message('טוען זמנים'));
  const legend = h('p', { className: 'legend' }, Object.keys(QUALITY).map(quality)), note = h('p', { className: 'note', role: 'status' }, 'מחפש מיקומי אוטובוסים');
  view.append(back('#stops'), title, sub, legend, note, body);
  const stop = new AbortController();
  let board = null, live = new Map();
  const draw = () => {
    if (!board) return;
    title.replaceChildren(h('bdi', {}, board.place.name));
    sub.textContent = [board.place.stopCode && `תחנה ${board.place.stopCode}`, `עודכן ב-${time(board.at)}`].filter(Boolean).join(' · ');
    const rows = withLive(board.stopTimes, live);
    body.replaceChildren(rows.length ? h('ul', { className: 'rows' }, rows.map(departureRow)) : message('אין יציאות קרובות מהתחנה'));
  };
  async function loadBoard() {
    try {
      board = { ...await api.departures(stopId, stop.signal), at: Date.now() };
      draw();
    } catch {
      if (stop.signal.aborted) return;
      if (board) sub.textContent = 'העדכון האחרון לא הצליח, הזמנים עלולים להיות ישנים';
      else body.replaceChildren(failed(render));
    }
  }
  async function loadLive() {
    try {
      live = await api.liveDelays(stopId, stop.signal);
      const age = Math.min(...[...live.values()].map(l => l.age));
      note.textContent = live.size ? `הערכה מחושבת לפי מיקום האוטובוס לפני ${duration(age / 1000)} או יותר` : 'אין כרגע מיקומי אוטובוסים לתחנה הזו';
    } catch {
      if (stop.signal.aborted) return;
      live = new Map(); // old estimates would mislead
      note.textContent = 'לא התקבלו מיקומי אוטובוסים, ולכן מוצג לוח הזמנים בלבד';
    }
    draw();
  }
  const refresh = () => { if (!document.hidden) { loadBoard(); loadLive(); } };
  const timer = setInterval(refresh, 60000); // the positions change about once a minute
  document.addEventListener('visibilitychange', refresh);
  leave = () => { stop.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  refresh();
}

function departureRow({ s, at, quality: q }) {
  const off = s.cancelled || s.tripCancelled, iso = new Date(at).toISOString();
  return h('li', { className: off ? 'off' : '' }, plate(s),
    h('span', {}, h('bdi', {}, destination(s)), h('small', {}, [dayLabel(iso), s.agencyName].filter(Boolean).join(' · '))),
    h('span', { className: `num ${q}` }, off ? 'בוטל' : untilText(iso), !off && quality(q)));
}

function render() {
  leave(); leave = () => {};
  view.replaceChildren();
  view.className = '';
  const [name, arg] = (location.hash.slice(1) || 'plan').split('/');
  const isStops = name === 'stops' || name === 'stop';
  document.querySelectorAll('#tabs a').forEach((a, i) => { if (i === +isStops) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (name === 'results') resultsView();
  else if (name === 'trip') tripView(+arg);
  else if (name === 'stops') stopsView();
  else if (name === 'about') aboutView();
  else if (name === 'stop' && arg) stopView(decodeURIComponent(arg));
  else planView();
  scrollTo(0, 0);
}
addEventListener('hashchange', () => { render(); view.querySelector('h1')?.focus({ preventScroll: true }); });
render();
