// Copies the non-TypeScript files the server reads at runtime (email templates) from src/ to build/src/.
// tsc emits only .js, and the templates are read from __dirname. Written in Node to run the same under sh and cmd.exe.
const fs = require('fs');
const path = require('path');

const ASSET_EXTENSIONS = ['.ejs'];
const SOURCE = 'src';
const TARGET = path.join('build', 'src');

let copied = 0;
for (const entry of fs.readdirSync(SOURCE, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !ASSET_EXTENSIONS.includes(path.extname(entry.name))) continue;
  const from = path.join(entry.parentPath, entry.name);
  const to = path.join(TARGET, path.relative(SOURCE, from));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied++;
}
console.log(`Copied ${copied} asset file(s) to ${TARGET}`);
