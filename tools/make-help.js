// Prints the `make help` listing from the `## description` comments in the Makefile.
// Written in Node so `make help` works the same from bash, PowerShell and cmd.
const fs = require('fs');

const makefile = process.argv[2] || 'Makefile';
const cyan = (s) => `\x1b[36m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;

console.log('Usage: make <target>');
for (const line of fs.readFileSync(makefile, 'utf8').split(/\r?\n/)) {
  const section = line.match(/^##@\s*(.*)$/);
  if (section) {
    console.log(`\n${bold(section[1])}`);
    continue;
  }
  const target = line.match(/^([a-zA-Z0-9_-]+):.*?##\s*(.*)$/);
  if (target) console.log(`  ${cyan(target[1].padEnd(16))} ${target[2]}`);
}
