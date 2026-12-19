import { reactRouter } from '@react-router/dev/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  ssr: {
    // The runtime image carries only dist/ plus the four native/heavy
    // externals (scripts/bundle.mjs), so the server build bundles the rest.
    noExternal: true,
    external: ['sharp', '@node-rs/argon2', 'libheif-js', 'postgres'],
  },
});
