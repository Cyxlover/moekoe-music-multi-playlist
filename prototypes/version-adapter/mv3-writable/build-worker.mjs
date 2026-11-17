// 生成可信持久层 worker.js：schema 与校验规则来自 ../list-store.mjs 与 ../cover-store.mjs，
// 消息层来自 worker-bridge.txt。两处共用一份定义，格式版本号与形状不可能各写各的
// （#2 的 build-main.mjs 是同一做法）。worker.js 是经典脚本（manifest 没有声明
// type: module），所以这里剥掉 export 并包进 IIFE。
import { readFile, writeFile } from 'node:fs/promises';

const store = await readFile(new URL('../list-store.mjs', import.meta.url), 'utf8');
// 封面缓存的规则（TTL、容量、条目形状）与列表数据严格分开：同一个 Worker、
// 同一套存储 API，但缓冲键不同、形状不同。
const covers = await readFile(new URL('../cover-store.mjs', import.meta.url), 'utf8');
const bridge = await readFile(new URL('worker-bridge.txt', import.meta.url), 'utf8');
const strip = source => source.replace(/^export /gm, '');
const body = [store, covers].map(strip).join('\n');
const banner = '// 由 build-worker.mjs 生成，请勿手改；改 ../list-store.mjs、../cover-store.mjs 或 worker-bridge.txt 后重新生成。';
const output = `${banner}\n(() => {\n'use strict';\n${body}\n${bridge}\n})();\n`;
await writeFile(new URL('worker.js', import.meta.url), output);
