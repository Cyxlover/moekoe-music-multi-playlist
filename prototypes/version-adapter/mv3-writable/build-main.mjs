// Produce the local MAIN capability script from the checked-in host adapter.
// The capability layer needs the read/build-entry helpers plus `describeSong` for its queue
// summaries; the in-memory list rules stay out of MAIN on purpose (they are Worker policy).
import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../adapter.mjs', import.meta.url), 'utf8');
const host = source.split('// In-memory prototype state only.')[0];
const describe = source.slice(source.indexOf('export function describeSong'));
const adapter = `${host}${describe}`.replaceAll('export ', '');
const bridge = await readFile(new URL('capability-bridge.txt', import.meta.url), 'utf8');
await writeFile(new URL('capability-main.js', import.meta.url), `(() => {\n'use strict';\n${adapter}\n${bridge}\n})();\n`);
