// Alert logic tests (no network). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, compose, inQuietHours } from '../alerts.mjs';

const cfg = { follow: ['a'], fresh_snow_24h_cm: 20, forecast_overnight_cm: 20, score_jump: 15, score_jump_min_score: 60, score_jump_days: [1], quiet_hours: ['22:00', '06:30'], health: {} };
function latest({ fresh = 0, overnight = 0, score = 50 } = {}) {
  const sc = (s) => ({ score: s, reasons: ['sunny (7 h)'], confidence: { level: 'high' }, components: { avalanche: { value: 3 } } });
  return {
    today: '2026-12-21',
    dates: ['2026-12-21', '2026-12-22', '2026-12-23'],
    sources: {},
    recommendations: {},
    resorts: [{
      id: 'a', name: 'Alpha',
      recent: { summit: { last24hCm: fresh } },
      days: [{ date: '2026-12-21' }, { date: '2026-12-22', summit: { windows: { overnight } } }, { date: '2026-12-23', summit: { windows: { overnight: 0 } } }],
      scores: [sc(50), sc(score), sc(50)],
    }],
  };
}
const at = (iso) => new Date(iso);

test('fresh snow over the threshold alerts once per day', () => {
  const due = evaluate({ latest: latest({ fresh: 25 }), state: {}, cfg, now: at('2026-12-21T07:00:00Z') });
  assert.equal(due.snow.length, 1);
  assert.match(due.snow[0].title, /Alpha: 25 cm of fresh snow/);
  const again = evaluate({ latest: latest({ fresh: 27 }), state: { sent: { [due.snow[0].key]: 'x' } }, cfg, now: at('2026-12-21T10:00:00Z') });
  assert.equal(again.snow.length, 0);
});

test('overnight forecast alert names the day', () => {
  const due = evaluate({ latest: latest({ overnight: 22 }), state: {}, cfg, now: at('2026-12-21T07:00:00Z') });
  assert.equal(due.snow.length, 1);
  assert.match(due.snow[0].title, /22 cm forecast before Tuesday/);
});

test('score jump needs a reading from about a day ago', () => {
  const first = evaluate({ latest: latest({ score: 80 }), state: {}, cfg, now: at('2026-12-21T07:00:00Z') });
  assert.equal(first.snow.length, 0); // no history yet
  const state = { scores: { a: { '2026-12-22': [{ at: '2026-12-20T07:00:00Z', score: 60 }] } } };
  const due = evaluate({ latest: latest({ score: 80 }), state, cfg, now: at('2026-12-21T07:00:00Z') });
  assert.equal(due.snow.length, 1);
  assert.match(due.snow[0].title, /score 80 \(\+20\)/);
});

test('several alerts become one notification, biggest snow first', () => {
  const due = evaluate({ latest: latest({ fresh: 25, overnight: 30 }), state: {}, cfg, now: at('2026-12-21T07:00:00Z') });
  const n = compose(due, latest(), 'https://x.github.io/y/');
  assert.equal(n.length, 1);
  assert.match(n[0].title, /30 cm forecast.*and 1 more/);
  assert.equal(n[0].message.split('\n').length, 2);
});

test('quiet hours wrap past midnight', () => {
  assert.equal(inQuietHours(['22:00', '06:30'], at('2026-12-21T22:30:00Z')), true); // 23:30 Paris
  assert.equal(inQuietHours(['22:00', '06:30'], at('2026-12-21T05:00:00Z')), true); // 06:00 Paris
  assert.equal(inQuietHours(['22:00', '06:30'], at('2026-12-21T06:00:00Z')), false); // 07:00 Paris
});

test('unknown resort in the follow list is reported, not a crash', () => {
  const due = evaluate({ latest: latest(), state: {}, cfg: { ...cfg, follow: ['nope'] }, now: at('2026-12-21T07:00:00Z') });
  assert.match(due.health[0].line, /"nope"/);
});
