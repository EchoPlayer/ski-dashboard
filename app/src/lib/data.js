// Loads the data the scheduled job publishes next to the app.
// Always asks the network first (cache: 'no-cache' revalidates with the server),
// so the page shows the latest run; the PWA adds an offline copy later.

export async function loadLatest() {
  const res = await fetch('./data/latest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`The data file could not be loaded (HTTP ${res.status}).`);
  return res.json();
}

export async function loadStatus() {
  const res = await fetch('./data/status.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`The status file could not be loaded (HTTP ${res.status}).`);
  return res.json();
}
