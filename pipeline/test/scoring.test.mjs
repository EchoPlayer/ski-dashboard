// Scoring tests on small hand-made inputs. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { scoreAll, weightedFreshSnow, crowdPenalty, avalancheLevel, isClosed } from '../scoring/score.mjs';

const cfg = YAML.parse(readFileSync(new URL('../../config/scoring.yaml', import.meta.url), 'utf8'));
const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
const days = dates.map((date, i) => ({ date, weekday: (1 + i) % 7, zones: [], publicHoliday: null }));

function day(date, { overnight = 0, sun = 6, gust = 20, risk = 2, rain = 0 } = {}) {
  return {
    date,
    summit: {
      windows: { overnight, dayBefore: 0, twoDaysBefore: 0, threeDaysBefore: 0, duringTheDay: 0, skiHours: 0, rainLast48h: rain },
      sunHours: sun, cloudPct: 20, gustMaxKmh: gust, freeWindMaxKmh: gust / 1.3, freezingLevelM: 1200, snowByModel: {}, snowCm: overnight, precipMm: overnight,
    },
    avalanche: risk ? { level: risk, max: risk, source: 'bulletin' } : null,
    ensemble: null,
    bulletinWind: null,
  };
}
function resort(id, perDay) {
  return {
    id, name: id, summitAlt: 2500, baseAlt: 1200,
    report: { liftsOpen: 20, liftsTotal: 20, reportedAt: '2026-12-21T08:00:00Z' },
    snowDepth: { top: { cm: 150, source: 'resort' }, bottom: { cm: 60, source: 'resort' } },
    days: dates.map((d, i) => day(d, perDay[i] || {})),
  };
}

test('fresh snow is weighted by timing', () => {
  const w = { overnight: 20, dayBefore: 10, twoDaysBefore: 0, threeDaysBefore: 0, duringTheDay: 0 };
  assert.equal(weightedFreshSnow(w, cfg.fresh_snow.timing_weights).cm, 26); // 20×1 + 10×0.6
});

test('crowds: weekend + holidays, capped', () => {
  assert.equal(crowdPenalty({ weekday: 6, zones: ['A', 'B', 'C'], publicHoliday: null }, cfg).points, 14);
  assert.equal(crowdPenalty({ weekday: 6, zones: ['A', 'B', 'C'], publicHoliday: 'Noël' }, cfg).points, 15);
  assert.equal(crowdPenalty({ weekday: 2, zones: [], publicHoliday: null }, cfg).points, 0);
});

test('powder day scores higher than a windy grey day', () => {
  const data = { generatedAt: '2026-12-21T09:00:00Z', dates, days, resorts: [resort('powder', [{ overnight: 30 }]), resort('grey', [{ overnight: 2, sun: 0, gust: 70 }])] };
  const { scored } = scoreAll(data, cfg);
  const p = scored.find((r) => r.id === 'powder').days[0];
  const g = scored.find((r) => r.id === 'grey').days[0];
  assert.ok(p.score > g.score + 30, `${p.score} vs ${g.score}`);
  const total = Object.values(p.components).reduce((t, c) => t + (c.points ?? 0), 0);
  assert.equal(Math.round(total), p.score);
});

test('best-day note appears only when another day is clearly better', () => {
  // Day 1 (Tue) gets 35 cm overnight and sun; Monday is grey.
  const r = resort('a', [{ overnight: 0, sun: 1 }, { overnight: 35, sun: 7 }, {}, {}, {}]);
  const data = { generatedAt: '2026-12-21T09:00:00Z', dates, days, resorts: [r] };
  const { byDate } = scoreAll(data, cfg);
  const note = byDate['2026-12-21'].bestDay.better;
  assert.ok(note, 'expected a suggestion');
  assert.equal(note.date, '2026-12-22');
  assert.match(note.note, /Tuesday looks better: \+\d+ cm fresh snow.*Best resort a \d+ vs \d+ here/);
  // The reverse: from Tuesday, Monday is not suggested.
  assert.equal(byDate['2026-12-22'].bestDay.better, null);
});

test('never suggests a day with avalanche risk 4 or more', () => {
  const r = resort('a', [{ overnight: 0, sun: 1 }, { overnight: 40, sun: 7, risk: 4 }, {}, {}, {}]);
  const { byDate } = scoreAll({ generatedAt: '2026-12-21T09:00:00Z', dates, days, resorts: [r] }, cfg);
  assert.notEqual(byDate['2026-12-21'].bestDay.better?.date, '2026-12-22');
});

test('avalanche level is estimated beyond the bulletin and marked so', () => {
  const r = resort('a', [{ risk: 3 }, { risk: null, overnight: 35 }, {}, {}, {}]);
  const a = avalancheLevel(r, 1, cfg);
  assert.deepEqual([a.level, a.estimated], [4, true]);
});

test('closed only when the resort clearly says so', () => {
  const r = resort('a', []);
  assert.equal(isClosed(r, '2026-12-21', '2026-12-21T09:00:00Z'), null);
  r.report.liftsOpen = 0;
  assert.equal(isClosed(r, '2026-12-21', '2026-12-21T09:00:00Z'), 'no lifts open in the latest report');
  assert.equal(isClosed({ report: { seasonOpen: '2026-12-24' } }, '2026-12-21', '2026-12-21T09:00:00Z'), 'season not started');
});
