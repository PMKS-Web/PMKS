import { defineConfig } from 'vitest/config';

// Most specs are pure math, model, transcoding, and verification tests that
// never touch the DOM. Running them in Node avoids booting jsdom hundreds of
// times per test run; specs that render components or rely on real DOM/storage
// APIs opt into jsdom with `// @vitest-environment jsdom` on line 1.
export default defineConfig({
  test: {
    environment: 'node',
  },
});
