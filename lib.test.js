import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './lib.js';

test('Israel wall clock converts to UTC in winter, summer and on the change days', () => {
  assert.equal(L.fromLocalInput('2026-12-28T10:00'), '2026-12-28T08:00:00.000Z');
  assert.equal(L.fromLocalInput('2026-07-01T10:00'), '2026-07-01T07:00:00.000Z');
  assert.equal(L.fromLocalInput('2026-03-27T01:30'), '2026-03-26T23:30:00.000Z');
  assert.equal(L.fromLocalInput('2026-03-27T03:30'), '2026-03-27T00:30:00.000Z');
  assert.equal(L.toLocalInput(Date.parse('2026-12-28T22:30:00Z')), '2026-12-29T00:30');
});

test('polylines decode at precision 5 and 7, with negatives', () => {
  assert.deepEqual(L.decodePolyline({ points: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', precision: 5 }),
    [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  const enc = n => { let v = n < 0 ? -n * 2 - 1 : n * 2, s = ''; while (v >= 32) { s += String.fromCharCode(v % 32 + 32 + 63); v = Math.floor(v / 32); } return s + String.fromCharCode(v + 63); };
  assert.deepEqual(L.decodePolyline({ points: enc(320853000) + enc(1347818000), precision: 7 }), [[32.0853, 134.7818]]);
});

test('texts around their limits', () => {
  const now = Date.parse('2026-12-28T08:00:00Z');
  assert.equal(L.untilText('2026-12-28T08:00:40Z', now), 'עכשיו');
  assert.equal(L.untilText('2026-12-28T08:07:10Z', now), '7 דק׳');
  assert.equal(L.untilText('2026-12-28T09:30:00Z', now), '11:30');
  assert.equal(L.duration(3599), '1:00 שעות');
  assert.equal(L.duration(300), '5 דק׳');
  assert.equal(L.dayLabel('2026-12-28T21:00:00Z', now), '');
  assert.notEqual(L.dayLabel('2026-12-28T22:30:00Z', now), '');
});

test('places, lines and modes', () => {
  assert.equal(L.placeParam({ stopId: 'il_1', lat: 1, lon: 2 }), 'il_1');
  assert.equal(L.placeParam({ lat: 32.1, lon: 34.8 }), '32.1,34.8');
  assert.equal(L.lineName({ mode: 'REGIONAL_RAIL' }), 'רכבת');
  assert.equal(L.lineName({ mode: 'REGIONAL_RAIL', routeShortName: '', headsign: '735' }), 'רכבת 735');
  assert.equal(L.lineName({ mode: 'BUS', routeShortName: '142' }), '142');
  assert.ok(Math.abs(L.metersBetween({ lat: 32, lon: 34.8 }, { lat: 32.01, lon: 34.8 }) - 1112) < 2);
});

test('destinations from the Israeli feed', () => {
  assert.equal(L.destination({ headsign: 'פתח תקווה_הדר גנים' }), 'פתח תקווה, הדר גנים');
  assert.equal(L.destination({ headsign: '735', tripTo: { name: 'ירושלים/יצחק נבון' } }), 'ירושלים/יצחק נבון');
  assert.equal(L.destination({}), '');
});

test('a favorite replaces the one with its name and drops the stop id', () => {
  const home = L.addFavorite([], { name: 'בית', lat: 1, lon: 2, stopId: 'x' });
  assert.deepEqual(home, [{ name: 'בית', lat: 1, lon: 2 }]);
  assert.deepEqual(L.addFavorite(home, { name: 'בית', lat: 3, lon: 4 }), [{ name: 'בית', lat: 3, lon: 4 }]);
  assert.equal(L.addFavorite(home, { name: 'עבודה', lat: 3, lon: 4 }).length, 2);
});

const at = m => new Date(Date.parse('2026-12-28T08:00:00Z') + m * 60000).toISOString();
const LINE = [0, 10, 20].map((m, i) => ({ lat: 32, lon: 34.8 + i * 0.02, scheduledArrival: at(m), scheduledDeparture: at(m) }));
const minutes = ms => ms === null ? null : Math.round(ms / 60000);

test('delay is estimated from where the bus was', () => {
  const seen = (lon, m, stops = LINE, lat = 32) => minutes(L.estimateDelay(stops, { lat, lon, at: Date.parse(at(m)) }));
  assert.equal(seen(34.81, 5), 0);
  assert.equal(seen(34.81, 9), 4);
  assert.equal(seen(34.83, 13), -2);
  assert.equal(seen(34.8, -6), 0, 'waiting at the first stop');
  assert.equal(seen(34.8, 3), 3, 'left late');
  assert.equal(seen(34.81, 5, LINE, 32.1), null, 'far from the route');
  const loop = [...LINE, { ...LINE[1], scheduledArrival: at(30), scheduledDeparture: at(30) }];
  assert.equal(seen(34.83, 26, loop), 1, 'second pass on the same street');
});

test('departures get estimates, late buses return and passed ones go', () => {
  const now = Date.parse(at(0));
  const dep = (tripId, m, place = {}) => ({ tripId, place: { departure: at(m), scheduledDeparture: at(m), ...place } });
  const live = new Map([
    ['b', { stopTime: dep('b', 6), delay: 5 * 60000, age: 13 * 60000 }],
    ['late', { stopTime: dep('late', -5), delay: 7 * 60000, age: 60000 }],
    ['gone', { stopTime: dep('gone', -5), delay: 0, age: 60000 }],
    ['ends', { stopTime: dep('ends', -5, { pickupType: 'NOT_ALLOWED' }), delay: 7 * 60000, age: 60000 }],
  ]);
  assert.deepEqual(L.withLive([dep('a', 4), dep('b', 6)], live, now).map(r => [r.s.tripId, minutes(r.at - now), r.quality]),
    [['late', 2, 'live'], ['a', 4, 'schedule'], ['b', 11, 'partial']]);
});

test('streets on the way are merged, unnamed parts join the street before them', () => {
  const step = (streetName, distance) => ({ streetName, distance });
  assert.deepEqual(L.streets([step('', 20), step('דיזנגוף', 50), step('דיזנגוף', 30), step('ארלוזורוב', 200), step('', 10)]),
    [{ street: 'דיזנגוף', meters: 80 }, { street: 'ארלוזורוב', meters: 210 }]);
});

test('the rest of the trip is stretched by the pace of the buses, and never shortened', () => {
  const bus = (seen, delay) => ({ start: 0, planned: 30 * 60000, at: seen * 60000, delay: delay * 60000 });
  assert.deepEqual(L.stretchDelays([bus(25, 5)]).map(minutes), [8]); // 20 planned minutes took 25, 10 remain
  assert.deepEqual(L.stretchDelays([bus(15, -5)]).map(minutes), [-5]);
  assert.deepEqual(L.stretchDelays([bus(2, 0)]).map(minutes), [0]);
  assert.deepEqual(L.stretchDelays([]), []);
});

test('a mixed route rides both a bus and a train', () => {
  const route = (...modes) => ({ legs: modes.map(mode => ({ mode })) });
  assert.ok(L.isMixed(route('WALK', 'BUS', 'REGIONAL_RAIL')));
  assert.ok(!L.isMixed(route('WALK', 'BUS', 'TRAM')));
  assert.ok(!L.isMixed(route('WALK', 'REGIONAL_RAIL')));
});

test('the line colour changes at every transfer, not on a walk', () => {
  const legs = ['WALK', 'BUS', 'WALK', 'RAIL', 'BUS'].map(mode => ({ mode })), color = i => L.rideColors({ legs }, legs[i])[0];
  assert.equal(new Set([1, 3, 4].map(color)).size, 3);
});
