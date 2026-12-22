#!/usr/bin/env node
import { main } from '../src/cli.mjs';

main(process.argv.slice(2)).then((code) => {
  if (typeof code === 'number') process.exitCode = code;
}).catch((error) => {
  console.error('weekdigest: ' + (error && error.message ? error.message : String(error)));
  process.exitCode = 1;
});
