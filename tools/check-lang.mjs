// Checks web/lang/*.json: every text the app uses is there, and {placeholders} and tags survived.
// Usage: node tools/check-lang.mjs
import fs from 'node:fs';
const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const used = new Set();
for (const f of ['web/app.js', 'web/capture.js'])
  for (const m of read(f).matchAll(/\bL\(('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) used.add(Function('return ' + m[1])());
for (const m of read('web/index.html').matchAll(/<(\w+)[^>]* data-t>([\s\S]*?)<\/\1>/g)) used.add(m[2].trim());
for (const m of read('web/index.html').matchAll(/ title="([^"]+)"/g)) used.add(m[1]);
for (const f of ['Tray', 'Program', 'Server'])
  for (const m of read(`src/${f}.cs`).matchAll(/Lang\.T\(("(?:[^"\\]|\\.)*")/g)) used.add(JSON.parse(m[1]));
const sig = (s) => (s.match(/\{\w+\}|<[^>]+>/g) || []).filter((x) => x !== '{bin}').sort().join(' ');
let bad = 0;
const files = fs.readdirSync(new URL('web/lang/', root));
const all = new Set(files.flatMap((f) => Object.keys(JSON.parse(read('web/lang/' + f)))));
for (const f of files) {
  const d = JSON.parse(read('web/lang/' + f));
  for (const k of new Set([...used, ...all])) {
    if (!d[k]) { console.log(f, 'missing:', k); bad++; } else if (sig(k) !== sig(d[k])) { console.log(f, 'placeholders or tags differ:', k); bad++; }
  }
}
console.log(bad ? `${bad} problem(s)` : `${files.length} languages, ${all.size} texts, all good`);
process.exit(bad ? 1 : 0);
