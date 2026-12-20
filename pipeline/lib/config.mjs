// Loads the YAML config files and the resort list.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import YAML from 'yaml';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function loadYaml(rel) {
  return YAML.parse(await readFile(path.join(ROOT, rel), 'utf8'));
}

export async function loadConfig() {
  const [pipeline, scoring] = await Promise.all([loadYaml('config/pipeline.yaml'), loadYaml('config/scoring.yaml')]);
  return { pipeline, scoring };
}

export async function loadResorts() {
  const doc = await loadYaml('resorts/resorts.yaml');
  const resorts = (doc.resorts || []).filter((r) => r.enabled !== false);
  const ids = new Set();
  for (const r of resorts) {
    if (!r.id || !r.name) throw new Error(`Resort entry without id or name: ${JSON.stringify(r).slice(0, 120)}`);
    if (ids.has(r.id)) throw new Error(`Duplicate resort id: ${r.id}`);
    ids.add(r.id);
    for (const p of ['summit', 'base']) {
      if (!r[p] || typeof r[p].lat !== 'number' || typeof r[p].lon !== 'number' || typeof r[p].alt !== 'number') {
        throw new Error(`Resort ${r.id}: "${p}" needs lat, lon and alt`);
      }
    }
  }
  return resorts;
}
