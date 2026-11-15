// Produce the local MAIN capability script from the checked-in host adapter.
// The capability layer needs the read/build-entry helpers plus `describeSong` for its queue
// summaries; the list session (and its schema import) stay out of MAIN on purpose — they are
// session/Worker policy, and a classic wrapper has no module resolver.
import { readFile, writeFile } from 'node:fs/promises';

const source = await readFile(new URL('../adapter.mjs', import.meta.url), 'utf8');
const lines = source.split('// In-memory prototype state only.')[0].replace(/\r\n/g, '\n').split('\n');
// 经典包装里没有模块解析器：滤掉 import 行，连同它后面那一行空行，输出才与纳入版本库的文件一致。
const host = lines.filter((line, index) => !line.startsWith('import ') && !(line === '' && lines[index - 1]?.startsWith('import '))).join('\n');
const describe = source.slice(source.indexOf('export function describeSong'));
const adapter = `${host}${describe}`.replaceAll('export ', '');
const bridge = await readFile(new URL('capability-bridge.txt', import.meta.url), 'utf8');
await writeFile(new URL('capability-main.js', import.meta.url), `(() => {\n'use strict';\n${adapter}\n${bridge}\n})();\n`);
