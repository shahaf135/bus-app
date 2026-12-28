import * as api from './api.js';
import { createMap, addDot, show, runway, addMe, askForCompass, drawRoute, HERE, DEST } from './map.js';
import { time, toLocalInput, fromLocalInput, dayLabel, duration, untilText, distance, modeName, lineName, destination, addFavorite, isStreet, metersBetween, rideColors, streets, withLive } from './lib.js';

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

const rideStyle = (it, l) => { const [line, text] = rideColors(it, l); return `--ride: ${line}; --on-ride: ${text}`; };
const plate = x => h('span', { className: 'plate' }, h('bdi', {}, lineName(x)));
const QUALITY = { live: 'בזמן אמת', partial: 'הערכה', schedule: 'לפי לוח זמנים' };
const quality = q => h('span', { className: `quality ${q}` }, QUALITY[q]);
const message = (text, retry) => h('div', { className: 'message', role: 'status' }, h('p', {}, text),
  retry && h('button', { type: 'button', className: 'quiet', onclick: retry }, 'ניסיון נוסף'));
const failed = retry => message(navigator.onLine ? 'שירות הנתונים לא ענה' : 'אין חיבור לאינטרנט', retry);
// Goes back in history, so the previous screen returns as it was. The link serves pages opened directly.
const back = href => h('a', { className: 'back', href, onclick: e => { if (history.length > 1) { e.preventDefault(); history.back(); } } },
  chevron(), 'חזרה');

function icon(paths) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  return t.content.firstChild;
}
const chevron = () => icon('<path d="m9 5 7 7-7 7"/>');
const crosshair = () => icon('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>');

function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no geolocation'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ mine: true, name: 'המיקום שלי', lat: p.coords.latitude, lon: p.coords.longitude }),
      reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
  });
}
const NO_LOCATION = 'לא התקבל מיקום. אפשר לאשר גישה למיקום בהגדרות הדפדפן, או לבחור מקום ידנית';
const ISRAEL_CENTER = [{ lat: 32.12, lon: 34.75 }, { lat: 32.02, lon: 34.85 }]; // shown until the location arrives

/**
 * Asks for the location when a map opens and when the app is reopened. onFound gets it, and whether to move the map there.
 * busy says the screen no longer wants it. returned says the map went back to where it was left.
 */
function startAtMe(map, { returned, onFound, onFail, busy = () => false }) {
  let gone = false;
  const find = move => {
    if (document.hidden || busy()) return;
    locate().then(here => { if (!gone && !busy()) onFound(here, move); }, () => { if (!gone && !busy()) onFail(); });
  };
  const reopened = () => find(true);
  document.addEventListener('visibilitychange', reopened);
  find(!returned);
  return { find: reopened, stop: () => { gone = true; document.removeEventListener('visibilitychange', reopened); map.remove(); } };
}

/** Search field with suggestions. onPick gets a place, or null once the text no longer matches the pick. */
function placeField({ label, value, withLocation, extra, onPick }) {
  const list = h('ul', { className: 'suggestions', hidden: true });
  const note = h('p', { className: 'note', role: 'status' });
  const input = h('input', {
    id: `f-${label}`, type: 'text', autocomplete: 'off', enterKeyHint: 'search', value: value?.name ?? '',
    placeholder: 'כתובת, מקום או תחנה',
  });
  let timer, request;
  const close = () => { clearTimeout(timer); request?.abort(); list.hidden = true; list.replaceChildren(); };
  const pick = p => { close(); view.classList.remove('typing'); note.textContent = ''; input.value = p.name; onPick(p); };

  async function suggest() {
    const text = input.value.trim();
    if (text.length < 2) return;
    const mine = request = new AbortController();
    try {
      const found = await api.search(text, { signal: mine.signal });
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
  input.addEventListener('focus', () => { input.select(); list.hidden = !list.children.length; view.classList.add('typing'); });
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

const BY = { all: 'כל הקווים', bus: 'אוטובוס', rail: 'רכבת', mixed: 'אוטובוס ורכבת', tram: 'רכבת קלה', car: 'רכב', bike: 'אופניים' };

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
  const picked = (move = true) => {
    error.textContent = '';
    save.hidden = !trip.to || favorites().some(f => f.name === trip.to.name);
    showPlaces(move);
  };
  const from = placeField({ label: 'מוצא', value: trip.from, withLocation: true, onPick: p => { trip.from = p; picked(); } });
  const form = h('form', { className: 'panel', onsubmit: e => {
    e.preventDefault();
    error.textContent = !trip.from ? 'יש לבחור מוצא מהרשימה' : !trip.to ? 'יש לבחור יעד מהרשימה'
      : when.value !== 'now' && !at.value ? 'יש לבחור תאריך ושעה' : '';
    if (error.textContent) return;
    Object.assign(trip, { when: when.value, at: at.value, results: null });
    location.hash = '#results';
  } },
    h('header', {}, h('img', { src: 'icon-bus.png', alt: '', width: 32, height: 32 }), h('h1', { tabIndex: -1 }, 'לאן נוסעים')), favoritesRow(),
    from,
    placeField({ label: 'יעד', value: trip.to, extra: [save, swap], onPick: p => { trip.to = p; picked(); } }),
    h('div', { className: 'when' }, by, when, at), error,
    h('button', { className: 'primary' }, 'חיפוש מסלול'));
  view.classList.add('over-map');
  view.append(mapEl, form);

  const map = createMap(mapEl);
  let dots = [];
  // The panel covers the lower part of the map, so keep the places above it.
  const covered = () => mapEl.offsetHeight - Math.max(form.offsetTop, 160);
  const places = () => [trip.from, trip.to].filter(Boolean);
  function showPlaces(move) {
    dots.forEach(d => d.remove());
    dots = places().map(p => p.mine ? addMe(map, p) : addDot(map, p, p.name, p === trip.to ? DEST : HERE));
    if (move && dots.length) show(map, places(), covered());
  }
  const returned = show(map, places().length ? places() : ISRAEL_CENTER, covered());
  picked(false);
  // The trip starts where the person is, unless they chose or are typing another origin, or are heading here.
  const fromInput = from.querySelector('input');
  leave = startAtMe(map, { returned,
    busy: () => trip.to?.mine || (trip.from ? !trip.from.mine : fromInput.value) || document.activeElement === fromInput,
    onFound: (here, move) => { trip.from = here; fromInput.value = here.name; picked(move); },
    onFail: () => { if (!trip.from) error.textContent = NO_LOCATION; } }).stop;
}

// The licences of the data and the maps require these credits. They open from the info button on every map.
function aboutView() {
  const link = (text, href) => h('li', {}, h('a', { href, target: '_blank', rel: 'noopener' }, text));
  view.append(back('#stops'), h('h1', { tabIndex: -1 }, 'מקורות ויצירת קשר'), h('ul', { className: 'about' },
    link('נתוני נסיעה: Transitous', 'https://transitous.org/sources/'),
    link('מפות וכתובות: © OpenStreetMap', 'https://www.openstreetmap.org/copyright'),
    link('עיצוב המפה: OpenFreeMap', 'https://openfreemap.org/'),
    link('נתוני המפה: © OpenMapTiles', 'https://www.openmaptiles.org/'),
    link('מיקומי אוטובוסים: תחבורה ציבורית פתוחה', 'https://open-bus-map-search.hasadna.org.il/'),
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
      ? h('span', { className: 'walk' }, `${modeName(l.mode)} ${duration(l.duration)}`) : h('span', { style: rideStyle(it, l) }, plate(l)))),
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
    h('ol', { className: 'route' }, shownLegs(it).map(l => legItem(l, it)),
      h('li', { className: 'end' }, h('b', {}, time(it.endTime)), h('div', {}, h('strong', {}, h('bdi', {}, trip.to.name))))));
  const map = createMap(mapEl);
  leave = () => map.remove();
  drawRoute(map, it);
}

function legItem(l, it) {
  if (isStreet(l)) return h('li', { className: l.mode === 'WALK' ? 'on-foot' : '' }, h('b', {}, time(l.startTime)),
    h('div', {}, h('span', {}, `${modeName(l.mode)} ${duration(l.duration)}`, l.distance ? ` · ${distance(l.distance)}` : ''),
      l.mode === 'CAR' && h('a', { className: 'primary', target: '_blank', rel: 'noopener', href: `https://waze.com/ul?ll=${l.to.lat},${l.to.lon}&navigate=yes` }, 'ניווט ב-Waze'),
      l.mode !== 'WALK' && l.steps?.length > 0 && h('details', {}, h('summary', {}, 'הרחובות בדרך'),
        h('ol', {}, streets(l.steps).map(d => h('li', {}, h('bdi', {}, d.street), ` · ${distance(d.meters)}`))))));
  const between = l.intermediateStops ?? [];
  return h('li', { style: rideStyle(it, l) }, h('b', {}, time(l.startTime)), h('div', {},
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

const NEARBY_NEEDS_LOCATION = 'לא התקבל מיקום. אפשר לאשר גישה בהגדרות הדפדפן, או להתקרב במפה וללחוץ על תחנה';
const NEARBY = 5, NEXT = 3; // stops in the sheet, and departures under each
async function nearestStops(here, signal) {
  for (const d of [0.006, 0.02]) { // degrees, about 600 metres and then 2 kilometres
    const found = await api.stopsIn({ north: here.lat + d, south: here.lat - d, east: here.lon + d, west: here.lon - d }, signal);
    if (found.length) return found.map(s => ({ ...s, meters: metersBetween(here, s) })).sort((a, b) => a.meters - b.meters).slice(0, NEARBY);
  }
  return [];
}

/** The stops around a place with their next departures. update asks again, with estimates, so call it only while they are read. */
function nearbyStops(here, onStop) {
  const el = h('div', {}, message('מחפש תחנות קרובות')), stop = new AbortController();
  let items;
  const drawItem = i => {
    const rows = i.board && withLive(i.board.stopTimes, i.live).slice(0, NEXT);
    i.rows.replaceChildren(...!rows ? [h('li', {}, i.failed ? 'הזמנים לא התקבלו' : 'טוען זמנים')] : rows.length ? rows.map(departureRow) : [h('li', {}, 'אין יציאות קרובות')]);
  };
  const loadBoard = i => api.departures(i.stop.stopId, stop.signal).then(b => { i.board = b; }, () => { i.failed = true; }).then(() => drawItem(i));
  const loadLive = i => api.liveDelays(i.stop.stopId, stop.signal).then(l => { i.live = l; }, () => { i.live = new Map(); }).then(() => drawItem(i));
  const ready = (async function start() {
    try {
      items = (await nearestStops(here, stop.signal)).map(s => ({ stop: s, live: new Map(), rows: h('ul', { className: 'rows' }) }));
    } catch {
      if (!stop.signal.aborted) el.replaceChildren(failed(() => { el.replaceChildren(message('מחפש תחנות קרובות')); start(); }));
      return;
    }
    items.forEach(drawItem);
    el.replaceChildren(...items.length ? items.map(i => h('section', {},
      h('button', { type: 'button', className: 'stop-name', onclick: () => onStop(i.stop) }, h('strong', {}, h('bdi', {}, i.stop.name)),
        h('small', {}, [i.stop.stopCode && `תחנה ${i.stop.stopCode}`, distance(i.stop.meters)].filter(Boolean).join(' · '))), i.rows)) : [message('אין תחנות קרובות')],
      h('p', { className: 'legend' }, Object.keys(QUALITY).map(quality)));
    await Promise.all(items.map(loadBoard));
  })();
  return { el, here, stop: () => stop.abort(), redraw: () => items?.forEach(drawItem),
    update: async () => { await ready; items?.forEach(i => { loadBoard(i); loadLive(i); }); } };
}

/** Lets a sheet be pulled up and down. The handle also opens and closes it with a tap or the keyboard. */
function slide(sheet, handle, content, onOpen) {
  let from = null, dragged = false, tapped = -Infinity;
  const isOpen = () => sheet.classList.contains('open');
  const set = open => {
    const changed = open !== isOpen();
    sheet.classList.toggle('open', open);
    handle.ariaExpanded = open;
    if (!open) content.scrollTop = 0;
    if (open && changed) onOpen();
  };
  sheet.addEventListener('pointerdown', e => {
    dragged = false;
    if (e.isPrimary && !(isOpen() && content.contains(e.target))) from = { y: e.clientY, top: sheet.getBoundingClientRect().top };
  });
  sheet.addEventListener('pointermove', e => {
    if (!from || !dragged && Math.abs(e.clientY - from.y) < 8) return;
    if (!dragged) { dragged = true; sheet.setPointerCapture(e.pointerId); sheet.classList.add('dragging'); }
    sheet.style.transform = `translateY(${Math.max(0, from.top + e.clientY - from.y - sheet.offsetTop)}px)`;
  });
  const end = e => {
    if (from && dragged) {
      const by = e.clientY - from.y;
      sheet.classList.remove('dragging');
      sheet.style.transform = '';
      if (Math.abs(by) > 40) set(by < 0);
    } else if (from && e.type === 'pointerup' && handle.contains(e.target)) { // a tap right after a pull may never become a click
      tapped = e.timeStamp;
      set(!isOpen());
    }
    from = null;
  };
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', end);
  sheet.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true); // the end of a pull is not a tap
  handle.addEventListener('click', e => { if (e.timeStamp - tapped > 500) set(!isOpen()); });
  content.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) set(true); });
  return { set, isOpen };
}

function stopsView() {
  const mapEl = h('div', { className: 'backdrop' });
  const center = h('button', { type: 'button', className: 'locate', ariaLabel: 'חזרה למיקום שלי', onclick: () => { askForCompass(); sheet.set(false); me.find(); } }, crosshair());
  const handle = h('button', { type: 'button', className: 'handle', ariaExpanded: false, ariaLabel: 'רשימת התחנות' });
  const heading = h('h1', { tabIndex: -1 }, 'תחנות בסביבה'), all = h('button', { type: 'button', className: 'text', hidden: true, onclick: () => showNearby() }, 'לתחנות בסביבה');
  const content = h('div', { className: 'content' }, message('מאתר מיקום'));
  const sheetEl = h('section', { className: 'sheet', ariaLabel: 'תחנות' }, h('div', { className: 'grip' }, handle, heading, all), content);
  view.append(mapEl, center, sheetEl);

  let dot, nearby, board;
  const sheet = slide(sheetEl, handle, content, () => { if (!board) nearby?.update(); });
  const put = (...parts) => { content.replaceChildren(...parts); content.scrollTop = 0; };
  function showNearby() {
    board?.stop(); board = null;
    heading.hidden = false; all.hidden = true;
    put(nearby?.el ?? message(NEARBY_NEEDS_LOCATION));
    if (sheet.isOpen()) nearby?.update();
  }
  function showStop(s) {
    board?.stop();
    board = stopBoard(s.stopId, 'h2');
    heading.hidden = true; all.hidden = false;
    put(...board.parts);
    sheet.set(true);
    map.panInside([s.lat, s.lon], { paddingTopLeft: [40, 80 + runway()], paddingBottomRight: [40, sheetEl.offsetHeight + 16] });
  }
  const map = createMap(mapEl, showStop);
  map.on('click', () => sheet.set(false));
  const peek = () => innerHeight - center.getBoundingClientRect().bottom;
  show(map, ISRAEL_CENTER, peek());
  const me = startAtMe(map, {
    onFound: (here, move) => {
      dot?.remove(); dot = addMe(map, here);
      if (move) show(map, [here], peek());
      if (nearby && metersBetween(nearby.here, here) < 50) return;
      nearby?.stop();
      nearby = nearbyStops(here, showStop);
      if (!board) showNearby();
    },
    onFail: () => { if (!nearby && !board) put(h('div', { role: 'alert' }, message(NEARBY_NEEDS_LOCATION))); },
  });
  // Estimates cost several requests a stop, so they are fetched only while the sheet is open.
  const timer = setInterval(() => { if (!document.hidden && !board) sheet.isOpen() ? nearby?.update() : nearby?.redraw(); }, 60000);
  leave = () => { clearInterval(timer); board?.stop(); nearby?.stop(); me.stop(); };
}

/** One stop's departures, kept up to date until stop is called. */
function stopBoard(stopId, tag = 'h1') {
  const title = h(tag, { tabIndex: -1 }, 'תחנה'), sub = h('p', { className: 'sub' }), body = h('div', {}, message('טוען זמנים'));
  const legend = h('p', { className: 'legend' }, Object.keys(QUALITY).map(quality)), note = h('p', { className: 'note', role: 'status' }, 'מחפש מיקומי אוטובוסים');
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
      else body.replaceChildren(failed(refresh));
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
  refresh();
  return { parts: [title, sub, legend, note, body], stop: () => { stop.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); } };
}

function stopView(stopId) {
  const board = stopBoard(stopId);
  view.append(back('#stops'), ...board.parts);
  leave = board.stop;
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
  const [name, arg] = (location.hash.slice(1) || 'stops').split('/');
  const isStops = name === 'stops' || name === 'stop';
  document.querySelectorAll('#tabs a').forEach((a, i) => { if (isStops === (i === 0)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (name === 'results') resultsView();
  else if (name === 'trip') tripView(+arg);
  else if (name === 'stops') stopsView();
  else if (name === 'about') aboutView();
  else if (name === 'stop' && arg) stopView(decodeURIComponent(arg));
  else planView();
  scrollTo(0, runway());
}
addEventListener('hashchange', () => { render(); view.querySelector('h1')?.focus({ preventScroll: true }); });
if (navigator.standalone === false) document.documentElement.classList.add('iphone-tab'); // only iPhones and iPads have this property
render();

// The host lets phones keep old files for ten minutes, and an open tab keeps them for longer. Reloads when the site has changed.
const tags = async cache => {
  const files = performance.getEntriesByType('resource').map(r => r.name).filter(f => f.startsWith(new URL('.', location.href)) && /\.(js|css)$/.test(f) && !f.includes('/vendor/'));
  return (await Promise.all([location.pathname, ...new Set(files)].map(async f => (await fetch(f, { cache })).headers.get('etag')?.replace('W/', '')))).join();
};
const running = tags('force-cache');
async function update() {
  if (document.hidden) return;
  const changed = await tags('no-cache') !== await running;
  // Not while something is being read, and at most once a minute, in case servers disagree on the version.
  if (!changed || trip.to || !view.querySelector('.sheet:not(.open)') || Date.now() - (sessionStorage.updated ?? 0) < 60000) return;
  sessionStorage.updated = Date.now();
  location.reload();
}
const checkVersion = () => update().catch(() => {}); // offline, or storage is blocked
document.addEventListener('visibilitychange', checkVersion);
checkVersion();
