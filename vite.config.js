import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// The app lives in app/; the data job's output is copied to dist/data at deploy time.
// base './' makes the site work at https://<user>.github.io/<repo>/.
export default defineConfig({
  root: 'app',
  base: './',
  plugins: [svelte()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { fs: { allow: ['..'] } },
});
