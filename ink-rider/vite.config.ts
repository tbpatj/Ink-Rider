import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { mockRooms } from './dev/mockRooms';
import { resources } from './dev/resources';

// The site serves each game as one files/games/<name>/index.html, so the
// build inlines all JS and CSS into dist/index.html.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile(), mockRooms(), resources()],
  build: {
    // Ship the syntax as written (?., ||=, **): every browser the game targets has it.
    target: 'es2022',
    // Unminified: the file is small, and a readable build is easy to check.
    minify: false,
    cssMinify: false,
    modulePreload: false,
  },
});
