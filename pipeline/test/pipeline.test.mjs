// Tests on real replies saved from the 20 Dec 2026 probe. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { parseBra, depthAtAltitude, riskForAltitude, parisLocalToIso } from '../sources/bra.mjs';
import { snowFromPrecip, blendPoint, dailySummaries } from '../process/weather.mjs';
import { curve } from '../lib/curve.mjs';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const cfg = YAML.parse(readFileSync(new URL('../../config/pipeline.yaml', import.meta.url), 'utf8'));

test('avalanche bulletin: risk split by altitude, J+2, dates in UTC', () => {
  const b = parseBra(fx('bra_aravis.xml'));
  assert.equal(b.massif, 'Aravis');
  assert.deepEqual([b.risk.low, b.risk.high, b.risk.splitAltitude, b.risk.date], [2, 3, 1800, '2026-12-21']);
  assert.equal(b.riskJ2.max, 3);
  assert.equal(b.writtenAt, '2026-12-20T15:00:00.000Z');
  assert.equal(riskForAltitude(b.risk, 2400), 3);
  assert.equal(riskForAltitude(b.risk, 1500), 2);
  assert.equal(b.freshSnow.days.find((d) => d.periodEnds === '2026-12-20').maxCm, 30);
});

test('avalanche bulletin: snow depth interpolated between levels', () => {
  const b = parseBra(fx('bra_aravis.xml'));
  assert.equal(depthAtAltitude(b.snowDepth.levels, 1750).cm, 85); // halfway 60 → 110
  assert.equal(depthAtAltitude(b.snowDepth.levels, 2500).extrapolated, true);
});

test('Paris local time handles winter and summer offsets', () => {
  assert.equal(parisLocalToIso('2026-12-20T16:00:00'), '2026-12-20T15:00:00.000Z');
  assert.equal(parisLocalToIso('2027-03-30T16:00:00'), '2027-03-30T14:00:00.000Z');
});

test('curves interpolate and clamp', () => {
  const c = [[0, 0], [10, 0.35], [20, 0.65]];
  assert.equal(curve(c, 15), 0.5);
  assert.equal(curve(c, -5), 0);
  assert.equal(curve(c, 99), 0.65);
});

test('snow split: all snow when cold, none when warm', () => {
  assert.equal(snowFromPrecip(10, -5, cfg.snow_split) > 10, true);
  assert.equal(snowFromPrecip(10, 3, cfg.snow_split), 0);
  assert.equal(snowFromPrecip(0, -5, cfg.snow_split), 0);
});

test('blend and daily summary on real La Clusaz forecasts', () => {
  const load = (m) => JSON.parse(fx(`om_model_${m}.json`)).hourly;
  const models = { meteofrance_seamless: load('meteofrance_seamless'), ecmwf_ifs: load('ecmwf_ifs'), icon_seamless: load('icon_seamless') };
  const pt = { time: models.meteofrance_seamless.time, models };
  const b = blendPoint(pt, { primary: 'meteofrance_seamless', fallback: 'ecmwf_ifs', freezingModel: 'icon_seamless' }, cfg.snow_split, 2400);
  const [d] = dailySummaries(b, ['2026-12-20']);
  // Météo-France measured 25–30 cm at 1800 m overnight; at 2400 m we expect a bit more.
  assert.ok(d.windows.overnight > 20 && d.windows.overnight < 45, `overnight ${d.windows.overnight}`);
  assert.deepEqual(d.sources, ['meteofrance_seamless']);
  const late = dailySummaries(b, ['2026-12-26'])[0];
  assert.deepEqual(late.sources, ['ecmwf_ifs']);
});
