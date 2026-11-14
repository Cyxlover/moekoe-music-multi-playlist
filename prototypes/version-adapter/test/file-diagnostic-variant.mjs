// Builds a file-only diagnostic inside the disposable fixture profile, never an installable package.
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
