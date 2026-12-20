// Météo-France avalanche bulletins (BRA), one XML file per massif.
// API: https://public-api.meteofrance.fr/public/DPBRA/v1 with an "apikey" header.
//
// A bulletin written on day J around 16:00 is valid for day J+1 (until 18:00),
// and gives a maximum risk for J+2. Fresh-snow figures are 24-hour totals at a
// reference altitude, for periods ending at 06:00 UTC on the date given.

import { XMLParser } from 'fast-xml-parser';
import { fetchWithRetry } from '../lib/http.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ['NIVEAU', 'NEIGE24H', 'ECHEANCE', 'ENNEIGEMENT'].includes(name),
});

const num = (v) => (v === undefined || v === null || v === '' || Number(v) === -1 ? null : Number(v));
const text = (v) => (v === undefined || v === null ? null : typeof v === 'object' ? (v['#text'] ?? null) : String(v)).trim?.() || null;

/** Paris wall-clock time "2026-12-20T16:00:00" → ISO UTC string. */
export function parisLocalToIso(local) {
  if (!local) return null;
  const asUtc = new Date(`${local}Z`);
  // Offset of Paris at that moment (1 h in winter, 2 h in summer).
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(asUtc)
      .map((p) => [p.type, p.value]),
  );
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  const offsetMs = shown - asUtc.getTime();
  return new Date(asUtc.getTime() - offsetMs).toISOString();
}

/** Parse one bulletin's XML into the fields the app uses. */
export function parseBra(xml) {
  const doc = parser.parse(xml);
  const b = doc.BULLETINS_NEIGE_AVALANCHE;
  if (!b) throw new Error('Not a BRA bulletin');
  const cart = b.CARTOUCHERISQUE || {};
  const r = cart.RISQUE || {};
  const validDate = String(b.DATEVALIDITE || '').slice(0, 10);

  const splitAlt = num(r.ALTITUDE);
  const risk = {
    date: validDate,
    low: num(r.RISQUE1),
    high: num(r.RISQUE2),
    splitAltitude: splitAlt,
    max: num(r.RISQUEMAXI),
    splitIsGeographic: !splitAlt && Boolean(r.RISQUE2),
    trendLow: text(r.EVOLURISQUE1),
    trendHigh: text(r.EVOLURISQUE2),
    comment: text(r.COMMENTAIRE),
  };
  const riskJ2 = { date: String(r.DATE_RISQUE_J2 || '').slice(0, 10) || null, max: num(r.RISQUEMAXIJ2), label: text(cart.RisqueJ2), comment: text(cart.CommentaireRisqueJ2) };

  const slopes = cart.PENTE ? Object.entries(cart.PENTE).filter(([k, v]) => k !== 'COMMENTAIRE' && v === 'true').map(([k]) => k) : [];

  const enn = (b.ENNEIGEMENT || [])[0] || {};
  const snowDepth = {
    date: String(enn.DATE || '').slice(0, 10) || null,
    snowLineSouth: num(enn.LimiteSud),
    snowLineNorth: num(enn.LimiteNord),
    levels: (enn.NIVEAU || []).map((n) => ({ alt: num(n.ALTI), north: num(n.N), south: num(n.S) })).filter((n) => n.alt !== null),
  };

  const nf = b.NEIGEFRAICHE || {};
  const bulletinDate = String(b.DATEBULLETIN || '').slice(0, 10);
  const freshSnow = {
    altitude: num(nf.ALTITUDESS),
    days: (nf.NEIGE24H || []).map((d) => {
      const end = String(d.DATE).slice(0, 10);
      return { periodEnds: end, minCm: num(d.SS24Min), maxCm: num(d.SS24Max), rain: num(d.RR24), forecast: end > bulletinDate };
    }),
  };

  const met = b.METEO || {};
  const weather = {
    windAltitudes: [num(met.ALTITUDEVENT1), num(met.ALTITUDEVENT2)],
    comment: text(met.COMMENTAIRE),
    steps: (met.ECHEANCE || []).map((e) => ({
      time: e.DATE, windKmh: [num(e.FF1), num(e.FF2)], windDir: [e.DD1 || null, e.DD2 || null],
      freezingLevel: num(e.ISO0), rainSnowLimit: num(e.PLUIENEIGE), weatherCode: num(e.TEMPSSENSIBLE),
    })),
  };

  return {
    massifId: num(b.ID),
    massif: b.MASSIF || null,
    writtenAt: parisLocalToIso(b.DATEBULLETIN),
    validUntil: parisLocalToIso(b.DATEVALIDITE),
    publishedAt: parisLocalToIso(b.DATEDIFFUSION),
    amended: b.AMENDEMENT === 'true',
    risk,
    riskJ2,
    slopes,
    summary: text(cart.RESUME),
    stabilityTitle: text(b.STABILITE?.TITRE),
    snowQuality: text(b.QUALITE?.TEXTE),
    snowDepth,
    freshSnow,
    weather,
    warning: text(cart.AVIS) || text(cart.VIGILANCE),
  };
}

/** Snow depth (cm, mean of north and south) at an altitude, from the bulletin's levels. */
export function depthAtAltitude(levels, alt) {
  const pts = (levels || [])
    .map((l) => ({ alt: l.alt, cm: l.north !== null && l.south !== null ? (l.north + l.south) / 2 : l.north ?? l.south }))
    .filter((p) => p.cm !== null)
    .sort((a, b) => a.alt - b.alt);
  if (!pts.length || alt == null) return null;
  if (alt <= pts[0].alt) return { cm: alt < pts[0].alt - 300 ? 0 : pts[0].cm, atAltitude: pts[0].alt, extrapolated: alt < pts[0].alt };
  for (let i = 1; i < pts.length; i++) {
    if (alt <= pts[i].alt) {
      const a = pts[i - 1];
      const c = pts[i];
      return { cm: Math.round(a.cm + ((c.cm - a.cm) * (alt - a.alt)) / (c.alt - a.alt)), atAltitude: alt, extrapolated: false };
    }
  }
  const top = pts.at(-1);
  return { cm: top.cm, atAltitude: top.alt, extrapolated: true };
}

/** Risk level that applies to a resort: the band its summit is in, or the max when unclear. */
export function riskForAltitude(risk, alt) {
  if (!risk || risk.max == null) return null;
  if (risk.splitAltitude && risk.low != null && risk.high != null && alt != null) return alt > risk.splitAltitude ? risk.high : risk.low;
  return risk.max;
}

/** Fetch bulletins for the given massif ids. Failed massifs are reported, not thrown. */
export async function fetchBulletins(massifIds, { baseUrl, key, pauseMs = 1500 }) {
  if (!key) throw new Error('METEOFRANCE_API_KEY secret is not set');
  const redact = (s) => String(s).split(key).join('***');
  const bulletins = [];
  const errors = [];
  for (const id of massifIds) {
    try {
      const res = await fetchWithRetry(`${baseUrl}/massif/BRA?id-massif=${id}&format=xml`, { headers: { apikey: key }, redact, retries: 2 });
      const parsed = parseBra(await res.text());
      bulletins.push({ id, ...parsed });
    } catch (err) {
      const msg = redact(err.message);
      // 401/403 means the key is wrong or expired: no point trying the other massifs.
      if (err.status === 401 || err.status === 403) throw new Error(`Météo-France rejected the API key (HTTP ${err.status}). It may have expired. ${msg}`);
      errors.push({ id, error: msg });
    }
    await sleep(pauseMs);
  }
  if (!bulletins.length) throw new Error(`No bulletin could be read: ${errors.map((e) => `${e.id}: ${e.error}`).join('; ')}`);
  return { bulletins, errors };
}

/** Expiry date of the Météo-France key, read from the key itself (it is a JWT). Only the date is published. */
export function keyExpiry(key) {
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    return payload.exp ? new Date(payload.exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}
