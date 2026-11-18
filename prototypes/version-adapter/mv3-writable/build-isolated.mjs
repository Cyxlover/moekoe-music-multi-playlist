// 生成隔离内容脚本用的列表面板包：会话策略（adapter 的 accountLists）、来源描述往返（describeSong /
// hostSong）、纯规则（list-store）与面板逻辑（isolated-lists）合进一个经典脚本——MV3 的 content script
// 没有模块解析器。与 build-main.mjs 相反，这里**不要**宿主访问：面板只能经 MAIN 的能力层碰宿主，
// 所以 verifyBuild / connectHost 不进来，包只在 isolated 世界暴露一个工厂。
import { readFile, writeFile } from 'node:fs/promises';

const source = await readFile(new URL('../adapter.mjs', import.meta.url), 'utf8');
const store = await readFile(new URL('../list-store.mjs', import.meta.url), 'utf8');
// 封面缓存的纯规则（#27）：与 Worker / MAIN 同一个来源，隔离层只用来判断「命中没有、要不要写」。
const covers = await readFile(new URL('../cover-store.mjs', import.meta.url), 'utf8');
const panel = await readFile(new URL('../isolated-lists.mjs', import.meta.url), 'utf8');
const menu = await readFile(new URL('../menu-lists.mjs', import.meta.url), 'utf8');
const hostShapes = source.slice(source.indexOf('// 把持久化的来源描述还原成宿主能认的歌对象'), source.indexOf('export function describeSong'));
// describeSong 之后是宿主读取之外的部分，这里只取 describeSong 本身（下一个 export 之前）。
const describe = source.slice(source.indexOf('export function describeSong')).split('\nexport ')[0];
const session = source.slice(source.indexOf('// In-memory prototype state only.'), source.indexOf('export function hostSong')).split('// 把持久化的来源描述还原成宿主能认的歌对象')[0];
const body = [store, covers, hostShapes, describe, session, panel, menu].join('\n').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const banner = '// 由 build-isolated.mjs 生成，请勿手改；改 adapter.mjs / list-store.mjs / cover-store.mjs / isolated-lists.mjs / menu-lists.mjs 后重新生成。';
const output = `${banner}\n(() => {\n'use strict';\n${body}\n// 只暴露两个工厂：列表会话与在线菜单。面板决定怎么渲染、什么时候调用宿主能力。\nglobalThis.__moekoeLists = { createLists, createOnlineMenu };\n})();\n`;
await writeFile(new URL('lists-bundle.js', import.meta.url), output);
