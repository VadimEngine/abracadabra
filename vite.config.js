import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  // Served from https://<user>.github.io/abracadabra/
  base: '/abracadabra/',
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  // host: true also listens on the local network (as Create React App did),
  // so the dev build can be opened from a phone
  server: { port: 3000, host: true },
  // Same output folder as before, so "npm run deploy" and .gitignore are unchanged
  build: { outDir: 'build' },
});
