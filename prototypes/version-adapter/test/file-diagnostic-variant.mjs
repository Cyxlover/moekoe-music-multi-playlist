// Builds a file-only diagnostic inside the disposable fixture profile, never an installable package.
//
// 历史工具，不是产品代码。三件事必须说清楚：
//
// 1. 它服务的是 `mv3-diagnostic` 那套 #2 时代的老场景（`file-adapted`/`file-narrow`/`file-reload`/
//    `file-clear`/`asar-*`）：把诊断扩展的 manifest 与守卫在夹具里改写成只认 file 页的变体。
// 2. 它不再掩盖任何产品缺陷。`mv3-writable` 产品文件已经自身 file 可用 —— 场景 `lists-file-host`
//    装进生产同形的 `<profile>/renderer/target/resources/app.asar/dist/index.html`，**完全不经过本模块的
//    任何运行时改写**就注入并跑通。这里的一次性改写因此只是历史证据的复现手段，不是产品能力的证据。
// 3. 脆弱点：下面 `replaceOnce` 要求目标串在源文件里恰好出现一次，找不到或出现多次就抛
//    `Unexpected diagnostic source`（`mv3-diagnostic/worker.js` 的 `sender.url` 改写属于这类）。
//    源文件一旦改写这些串，这里会立刻失败，而不是静默失效。
import fs from 'node:fs/promises';
import path from 'node:path';

function replaceOnce(text, before, after) {
  const first = text.indexOf(before);
  if (first < 0 || text.indexOf(before, first + before.length) >= 0) throw new Error('Unexpected diagnostic source');
  return text.slice(0, first) + after + text.slice(first + before.length);
}

export async function adaptFileDiagnostic(directory, narrow = false) {
  const manifestPath = path.join(directory, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  for (const script of manifest.content_scripts) script.matches = [narrow ? 'file:///*/resources/app.asar/dist/index.html' : 'file:///*'];
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  for (const name of ['main.js', 'isolated.js']) {
    const file = path.join(directory, name);
    let text = await fs.readFile(file, 'utf8');
    text = replaceOnce(text, "location.hostname !== '127.0.0.1' || location.pathname !== '/fixture/'", `location.protocol !== 'file:' || !location.pathname.endsWith('${narrow ? '/resources/app.asar/dist/index.html' : '/moekoe-fixture/index.html'}')`);
    text = replaceOnce(text, 'event.origin !== location.origin', "(event.origin !== location.origin && event.origin !== 'null')");
    text = replaceOnce(text, '}, location.origin);', "}, '*');");
    if (name === 'main.js') {
      text = replaceOnce(text, 'req.status === 200 ?', '(req.status === 200 || req.status === 0) ?');
      text = replaceOnce(text, "} catch { return { ok: false, error: 'build, structure or account unavailable' }; }", "} catch (error) { window.__fixtureFileDiagnosticFailure = String(error.message); return { ok: false, error: 'build, structure or account unavailable' }; }");
    }
    await fs.writeFile(file, text);
  }
  const worker = path.join(directory, 'worker.js');
  const source = await fs.readFile(worker, 'utf8');
  await fs.writeFile(worker, replaceOnce(source, "!sender.url?.startsWith('http://127.0.0.1:')", `(!sender.url?.startsWith('file:///') || !new URL(sender.url).pathname.endsWith('${narrow ? '/resources/app.asar/dist/index.html' : '/moekoe-fixture/index.html'}'))`));
}
