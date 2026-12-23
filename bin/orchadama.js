#!/usr/bin/env node
import('../dist/orchadama/node/cli.js').then(module => module.runOrchadamaCli()).catch(error => {
  console.error('orchadama: ' + (error && error.message ? error.message : String(error)));
  console.error('Build first: npm run build:orchadama');
  process.exit(1);
});
