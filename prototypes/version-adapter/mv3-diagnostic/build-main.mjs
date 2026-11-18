// Produce a local classic MAIN content script from the checked-in host adapter.
import { readFile, writeFile } from 'node:fs/promises';
const adapter = (await readFile(new URL('../adapter.mjs', import.meta.url), 'utf8')).split('// In-memory prototype state only.')[0].replaceAll('export ', '');
const bridge = await readFile(new URL('main-bridge.txt', import.meta.url), 'utf8');
await writeFile(new URL('main.js', import.meta.url), `(() => {\n'use strict';\n${adapter}\n${bridge}\n})();\n`);
