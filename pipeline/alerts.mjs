// Phone alerts through ntfy (https://ntfy.sh): fresh snow, snow forecast overnight,
// score jumps for the resorts in config/alerts.yaml, and data problems.
// Each alert is sent once (remembered in alerts-state.json on the data branch);
// during quiet hours alerts wait for the next run. One notification per run.

import { fetchWithRetry } from './lib/http.mjs';

const DAY = 86_400_000;

function parisClock(d = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}
export function inQuietHours([from, to], d = new Date()) {
  const t = parisClock(d);
  return from <= to ? t >= from && t < to : t >= from || t < to;
}
const weekdayName = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long' });
const round = (x) => Math.round(x ?? 0);

/** Work out which alerts are due. Pure: no network. */
export function evaluate({ latest, state, cfg, now = new Date() }) {
  const nowIso = now.toISOString();
  const byId = Object.fromEntries(latest.resorts.map((r) => [r.id, r]));
  const snow = [];
  const health = [];
  const history = structuredClone(state.scores || {});
  const jumpAlerted = structuredClone(state.jumpAlerted || {});

  for (const id of cfg.follow || []) {
    const r = byId[id];
    if (!r) {
      health.push({ key: `unknown-resort:${id}:${latest.today}`, line: `alerts.yaml follows "${id}", which is not in the resort list.` });
      continue;
    }
    const risk = (i) => r.scores[i]?.components?.avalanche?.value;
    const warn = (i) => (risk(i) >= 4 ? ` Avalanche risk ${risk(i)}: very dangerous off-piste.` : '');
    const tomorrow = r.scores[1];

    // Fresh snow in the last 24 h.
    const fresh = r.recent?.summit?.last24hCm;
    if (fresh >= cfg.fresh_snow_24h_cm) {
      snow.push({
        key: `fresh:${id}:${latest.today}`,
        resort: id,
        date: latest.dates[1],
        cm: fresh,
        title: `${r.name}: ${round(fresh)} cm of fresh snow`,
        line: `${r.name}: ${round(fresh)} cm fell at the summit in 24 h. Tomorrow's score ${tomorrow?.score ?? '–'}.${warn(1)}`,
      });
    }

    // Snow forecast overnight before tomorrow and the day after.
    for (const i of [1, 2]) {
      const d = r.days[i];
      const on = d?.summit?.windows?.overnight;
      if (on >= cfg.forecast_overnight_cm) {
        snow.push({
          key: `overnight:${id}:${d.date}`,
          resort: id,
          date: d.date,
          cm: on,
          title: `${r.name}: ${round(on)} cm forecast before ${weekdayName(d.date)}`,
          line: `${r.name}: ${round(on)} cm forecast overnight before ${weekdayName(d.date)} (score ${r.scores[i].score ?? '–'}, confidence ${r.scores[i].confidence.level}).${warn(i)}`,
        });
      }
    }

    // Score jumps: compare with the score about 24 h ago for the same day.
    history[id] ??= {};
    for (const i of cfg.score_jump_days || [1, 2]) {
      const date = latest.dates[i];
      const sc = r.scores[i]?.score;
      if (!date || sc == null) continue;
      const h = (history[id][date] ||= []).filter((e) => new Date(nowIso) - new Date(e.at) <= 2 * DAY);
      const old = h.filter((e) => new Date(nowIso) - new Date(e.at) >= 20 * 3_600_000);
      const base = old.length ? old[0].score : null;
      const already = jumpAlerted[id]?.[date];
      const ref = base == null ? null : Math.max(base, already ?? -Infinity);
      if (ref != null && sc - ref >= cfg.score_jump && sc >= cfg.score_jump_min_score) {
        snow.push({
          key: `jump:${id}:${date}:${sc}`,
          resort: id,
          date,
          cm: 0,
          title: `${r.name} ${weekdayName(date)}: score ${sc} (+${sc - ref})`,
          line: `${r.name} on ${weekdayName(date)} is now ${sc}, up ${sc - ref} since yesterday: ${r.scores[i].reasons.slice(0, 2).join(', ') || 'better conditions'}.${warn(i)}`,
          onSent: () => ((jumpAlerted[id] ||= {})[date] = sc),
        });
      }
      h.push({ at: nowIso, score: sc });
      history[id][date] = h;
    }
    // Forget past days.
    for (const d of Object.keys(history[id])) if (d < latest.today) delete history[id][d];
  }

  // Data problems.
  const hc = cfg.health || {};
  if (latest.avalancheKeyExpires) {
    const days = Math.floor((new Date(latest.avalancheKeyExpires) - now) / DAY);
    if (days <= (hc.key_expiry_warning_days ?? 30)) {
      const week = Math.floor(now.getTime() / (7 * DAY));
      health.push({ key: `key-expiry:${week}`, line: days < 0 ? 'The Météo-France key has expired: avalanche levels are no longer updated.' : `The Météo-France key expires in ${days} days (${latest.avalancheKeyExpires.slice(0, 10)}). Renew it on portail-api.meteofrance.fr and update the METEOFRANCE_API_KEY secret.` });
    }
  }
  const av = latest.sources?.avalanche;
  if (av && !av.ok && /rejected the API key/.test(av.error || '')) {
    health.push({ key: `key-rejected:${latest.today}`, line: 'Météo-France rejected the API key. Create a new one and update the METEOFRANCE_API_KEY secret.' });
  }
  const fc = latest.sources?.forecast;
  if (fc?.lastSuccessAt && (now - new Date(fc.lastSuccessAt)) / 3_600_000 >= (hc.forecast_stale_hours ?? 12)) {
    health.push({ key: `forecast-stale:${latest.today}`, line: `Weather forecast downloads have failed since ${fc.lastSuccessAt.slice(0, 16).replace('T', ' ')} UTC. The app shows the last good forecast.` });
  }

  const sent = state.sent || {};
  return {
    snow: snow.filter((a) => !sent[a.key]),
    health: health.filter((a) => !sent[a.key]),
    history,
    jumpAlerted,
  };
}

/** Build the notifications for this run (at most one for snow, one for data problems). */
export function compose(due, latest, siteUrl) {
  const out = [];
  if (due.snow.length) {
    // Biggest snow first; one notification listing every alert.
    const items = [...due.snow].sort((a, b) => b.cm - a.cm);
    const resorts = [...new Set(items.map((a) => a.resort))];
    out.push({
      kind: 'snow',
      keys: items.map((a) => a.key),
      items,
      title: items.length === 1 ? items[0].title : `${items[0].title}, and ${items.length - 1} more`,
      message: items.map((a) => a.line).join('\n'),
      tags: ['snowflake'],
      priority: 4,
      click: resorts.length === 1 ? `${siteUrl}#/resort/${encodeURIComponent(resorts[0])}/${items[0].date}` : siteUrl,
    });
  }
  if (due.health.length) {
    out.push({
      kind: 'health',
      keys: due.health.map((a) => a.key),
      items: due.health,
      title: 'Ski dashboard: data problem',
      message: due.health.map((a) => a.line).join('\n'),
      tags: ['warning'],
      priority: 3,
      click: `${siteUrl}#/status`,
    });
  }
  return out;
}

async function publish(server, topic, n) {
  const res = await fetchWithRetry(server.replace(/\/$/, ''), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, title: n.title, message: n.message, tags: n.tags, priority: n.priority, click: n.click }),
    retries: 2,
    redact: (s) => String(s).split(topic).join('***'),
  });
  return res.status;
}

/**
 * Evaluate, send, and return the new state plus a summary for the app.
 * Never throws: alert problems must not stop the data from being published.
 */
export async function runAlerts({ latest, state = {}, cfg, topic, siteUrl, test = false, now = new Date() }) {
  const names = Object.fromEntries(latest.resorts.map((r) => [r.id, r.name]));
  const summary = {
    configured: Boolean(topic),
    follow: (cfg.follow || []).map((id) => ({ id, name: names[id] ?? `${id} (unknown)` })),
    thresholds: { fresh_snow_24h_cm: cfg.fresh_snow_24h_cm, forecast_overnight_cm: cfg.forecast_overnight_cm, score_jump: cfg.score_jump, score_jump_min_score: cfg.score_jump_min_score },
    quietHours: cfg.quiet_hours,
    held: 0,
    recent: [],
    error: null,
  };
  const newState = { sent: { ...(state.sent || {}) }, scores: state.scores || {}, jumpAlerted: state.jumpAlerted || {}, log: [...(state.log || [])] };
  try {
    const due = evaluate({ latest, state, cfg, now });
    newState.scores = due.history;
    newState.jumpAlerted = due.jumpAlerted;
    let notes = compose(due, latest, siteUrl);

    if (test) {
      const pick = latest.recommendations?.[latest.dates[1]]?.pick;
      notes = [
        {
          kind: 'test',
          keys: [],
          items: [],
          title: 'Ski dashboard: test alert',
          message: `Alerts work. Tomorrow's pick: ${pick ? `${pick.name} ${pick.score}/100` : 'none'}. Following: ${summary.follow.map((f) => f.name).join(', ')}.`,
          tags: ['white_check_mark'],
          priority: 3,
          click: siteUrl,
        },
        ...notes,
      ];
    }

    const quiet = !test && inQuietHours(cfg.quiet_hours || ['22:00', '06:30'], now);
    if (!topic) {
      summary.held = notes.length;
      if (notes.length) console.log(`  alerts: ${notes.length} due, but the NTFY_TOPIC secret is not set`);
    } else if (quiet) {
      summary.held = notes.length;
      if (notes.length) console.log(`  alerts: ${notes.length} held for quiet hours`);
    } else {
      for (const n of notes) {
        try {
          await publish(cfg.ntfy_server || 'https://ntfy.sh', topic, n);
          for (const k of n.keys) newState.sent[k] = now.toISOString();
          for (const it of n.items) it.onSent?.();
          newState.log.unshift({ at: now.toISOString(), kind: n.kind, title: n.title, message: n.message });
          console.log(`  alert sent: ${n.title}`);
        } catch (err) {
          summary.error = String(err.message).slice(0, 200);
          console.log(`  alert failed (will retry next run): ${summary.error}`);
        }
      }
    }
  } catch (err) {
    summary.error = String(err.message || err).slice(0, 200);
    console.log('  alerts error:', summary.error);
  }
  // Keep the state small.
  const cutoff = now.getTime() - 14 * DAY;
  newState.sent = Object.fromEntries(Object.entries(newState.sent).filter(([, at]) => new Date(at).getTime() >= cutoff));
  newState.log = newState.log.slice(0, 20);
  summary.recent = newState.log.slice(0, 8);
  return { state: newState, summary };
}
