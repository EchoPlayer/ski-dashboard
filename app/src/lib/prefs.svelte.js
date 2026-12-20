// Favourites, filters and the chosen view, shared by every screen and saved on this device.
import { DEFAULT_FILTERS, load, loadList, save } from './rank.js';

export const prefs = $state({
  favourites: loadList('ski.favourites'),
  filters: load('ski.filters', { ...DEFAULT_FILTERS }),
  view: load('ski.view', { v: 'next' }).v,
});

export function toggleFavourite(id) {
  prefs.favourites = prefs.favourites.includes(id) ? prefs.favourites.filter((x) => x !== id) : [...prefs.favourites, id];
}

// Save whenever something changes.
$effect.root(() => {
  $effect(() => save('ski.favourites', $state.snapshot(prefs.favourites)));
  $effect(() => save('ski.filters', $state.snapshot(prefs.filters)));
  $effect(() => save('ski.view', { v: prefs.view }));
});
