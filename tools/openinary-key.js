// Copies the API key Openinary prints on its first start into .env (OPENINARY_API_KEY).
// Openinary shows that key once, in the container log, and has no way to preset one.
// Written in Node so `make openinary-key` works the same from bash, PowerShell and cmd.
const fs = require('fs');
const { execSync } = require('child_process');

const ENV_FILE = '.env';
const SERVICE = 'openinary';
const WAIT_MS = 30000;

function keyFromLogs() {
  let logs = '';
  try {
    logs = execSync(`docker compose logs --no-color ${SERVICE}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
  const keys = [...logs.matchAll(/API Key:\s*([A-Za-z0-9_-]{20,})/g)];
  return keys.length ? keys[keys.length - 1][1] : undefined;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function currentKey(env) {
  const line = env.match(/^OPENINARY_API_KEY=(.*)$/m);
  return line ? line[1].trim() : '';
}

if (!fs.existsSync(ENV_FILE)) {
  console.error(`${ENV_FILE} not found: run \`make env\` first.`);
  process.exit(1);
}
let env = fs.readFileSync(ENV_FILE, 'utf8');
const existing = currentKey(env);

let key = keyFromLogs();
for (const start = Date.now(); !key && !existing && Date.now() - start < WAIT_MS; key = keyFromLogs()) {
  sleep(2000);
}

if (!key) {
  if (existing) {
    console.log(`OPENINARY_API_KEY is already set in ${ENV_FILE}; no new key in the ${SERVICE} log.`);
    process.exit(0);
  }
  console.error(
    `No API key in the ${SERVICE} log. Openinary prints it only on its very first start.\n` +
      `To get a new one, remove its data and start it again:\n` +
      `  docker compose rm -sf ${SERVICE}, delete the .data/openinary/data folder, then docker compose up -d ${SERVICE}`
  );
  process.exit(1);
}
if (key === existing) {
  console.log(`OPENINARY_API_KEY in ${ENV_FILE} is up to date.`);
  process.exit(0);
}

const eol = env.includes('\r\n') ? '\r\n' : '\n';
env = /^OPENINARY_API_KEY=.*$/m.test(env)
  ? env.replace(/^OPENINARY_API_KEY=.*$/m, `OPENINARY_API_KEY=${key}`)
  : `${env.replace(/\s*$/, '')}${eol}OPENINARY_API_KEY=${key}${eol}`;
fs.writeFileSync(ENV_FILE, env);
console.log(`Saved the Openinary API key to ${ENV_FILE} (OPENINARY_API_KEY).`);
