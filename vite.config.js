import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths let the same build work at a GitHub Pages project URL.
  base: './',
  build: { target: 'esnext' },
});
