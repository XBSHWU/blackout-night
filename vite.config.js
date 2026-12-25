import { defineConfig } from 'vite';

// Relative addresses, so the built game also runs from a subfolder such as
// https://<account>.github.io/blackout-night/.
export default defineConfig({
  base: './',
  build: { rolldownOptions: { input: ['index.html', 'sounds.html'] } },
});
