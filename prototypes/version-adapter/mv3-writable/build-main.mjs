// Produce the local MAIN capability script from the checked-in host adapter.
// The capability layer needs the read/build-entry helpers plus `describeSong` for its queue
// summaries; the list session (and its schema import) stay out of MAIN on purpose — they are
// session/Worker policy, and a classic wrapper has no module resolver.
import { readFile, writeFile } from 'node:fs/promises';
import { LIMITS } from '../list-store.mjs';

const source = await readFile(new URL('../adapter.mjs', import.meta.url), 'utf8');
const lines = source.split('// In-memory prototype state only.')[0].replace(/\r\n/g, '\n').split('\n');
// 经典包装里没有模块解析器：滤掉 import 行，连同它后面那一行空行，输出才与纳入版本库的文件一致。
const host = lines.filter((line, index) => !line.startsWith('import ') && !(line === '' && lines[index - 1]?.startsWith('import '))).join('\n');
const describe = source.slice(source.indexOf('export function describeSong'));
const adapter = `${host}${describe}`.replaceAll('export ', '');
// 封面缓存的规则（/privilege/lite 路由与响应判定）与 Worker 共用同一份定义：
// 判「有没有封面」这件事只能有一个实现，否则 Worker 的负缓存和页面的正缓存会各说各话。
// 放在桥之前，桥只调用、不复制。
const coverRules = (await readFile(new URL('../cover-store.mjs', import.meta.url), 'utf8')).replace(/^export /gm, '');
const bridge = await readFile(new URL('capability-bridge.txt', import.meta.url), 'utf8');
// 载荷上限只在 list-store.mjs 里定义一次：模板留占位符，这里在构建期把数字注进去。
// 目的不是省字数，是不让「桥 64 / 会话 128」这类不一致有第二次机会（#15 缺陷 2）。
const limits = `Object.freeze({ name: ${LIMITS.name}, hash: ${LIMITS.hash}, id: ${LIMITS.id} })`;
if (!bridge.includes('__MOEKOE_LIMITS__')) throw new Error('capability-bridge.txt 缺少 __MOEKOE_LIMITS__ 占位符');
const injected = bridge.replaceAll('__MOEKOE_LIMITS__', limits)
  .replaceAll('__MOEKOE_QUEUE_LIMIT__', String(LIMITS.items))
  .replaceAll('__MOEKOE_ACCOUNT_LIMIT__', String(LIMITS.account));
if (!/const LIMITS = Object\.freeze\(\{ name: \d+, hash: \d+, id: \d+ \}\);/.test(injected)) throw new Error('LIMITS 注入失败：模板形状变了');
// 与 worker.js / lists-bundle.js 用同一句话（#42）：生成物第一行就写明它由谁生成、改了哪个源文件要重跑。
const banner = '// 由 build-main.mjs 生成，请勿手改；改 ../adapter.mjs、../cover-store.mjs 或 capability-bridge.txt 后重新生成。';
const output = `${banner}\n(() => {\n'use strict';\n${adapter}\n${coverRules}\n${injected}\n})();\n`;
await writeFile(new URL('capability-main.js', import.meta.url), output);
