#!/usr/bin/env node
// Hcanvas CLI entry (independent built output; run npm run build:hcanvas).
import('../dist/hcanvas-node/hcanvas/cli.js').catch(error => {
  console.error('hcanvas: ' + (error && error.message ? error.message : String(error)));
  console.error('Build first: npm run build:hcanvas');
  process.exit(1);
});
