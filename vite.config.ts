import { defineConfig } from 'vite'

// The workbench lives in web/ and imports the library straight from src/.
// Built output goes to dist-web/ (git-ignored) with relative asset paths so it
// can be served from any sub-path, including a static bucket or nginx root.
export default defineConfig({
  root: 'web',
  base: './',
  build: {
    outDir: '../dist-web',
    emptyOutDir: true,
    target: 'es2022',
  },
})
