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
