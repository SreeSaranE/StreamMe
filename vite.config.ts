import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildGoogleFontsUrl } from './src/typography.ts';

function googleFontsPlugin(): Plugin {
  return {
    name: 'inject-google-fonts',
    transformIndexHtml() {
      return [
        {
          tag: 'link',
          attrs: { rel: 'stylesheet', href: buildGoogleFontsUrl() },
          injectTo: 'head',
        },
      ];
    },
  };
}

export default defineConfig({ plugins: [react(), googleFontsPlugin()] });
