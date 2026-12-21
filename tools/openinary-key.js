// Keeps a working Openinary API key in the backend's api/.env (OPENINARY_API_KEY).
//
//   node tools/openinary-key.js           (make openinary-key, also run by make up)
//     Keeps the key in api/.env while Openinary accepts it. Otherwise saves the key that Openinary
//     prints once in its log on its very first start (docker-compose.yml has it create the admin
//     account and that key), waiting for it on fresh data.
//   node tools/openinary-key.js --renew   (make openinary-key-renew)
//     Creates a new key with the current one (keys expire after a year) and saves it. The old key
//     stays valid until it expires, so a running backend keeps working until it rereads api/.env.
////   Both then set the requests a minute each key allows (Openinary's default is 100) to
//   OPENINARY_API_KEY_RATE_LIMIT from api/.env, when it is set. Every upload, delete and list counts.
//
// Written in Node so the make targets work the same from bash, PowerShell and cmd.
const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

// Relative to the repository root, where make runs this script and `docker compose` finds its file.
const ROOT = path.join(__dirname, '..');
const ENV_FILE = 'api/.env';
const ENV_PATH = path.join(ROOT, ENV_FILE);
const SERVICE = 'openinary';
const WAIT_MS = 30000;
const DASHBOARD = 'http://localhost:4000';
const ADMIN_LOGIN = 'admin@refchat.local / YH2xFchzgufv';
const WARN_DAYS = 30;

function envValue(env, name) {
  const line = env.match(new RegExp(`^${name}=(.*)$`, 'm'));
  return line ? line[1].trim() : '';
}

function saveKey(env, key) {
  const eol = env.includes('\r\n') ? '\r\n' : '\n';
  const next = /^OPENINARY_API_KEY=.*$/m.test(env)
    ? env.replace(/^OPENINARY_API_KEY=.*$/m, `OPENINARY_API_KEY=${key}`)
    : `${env.replace(/\s*$/, '')}${eol}OPENINARY_API_KEY=${key}${eol}`;
  fs.writeFileSync(ENV_PATH, next);
}

function keyFromLogs() {
  let logs = '';
  try {
    logs = execSync(`docker compose logs --no-color ${SERVICE}`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
  const keys = [...logs.matchAll(/API Key:\s*([A-Za-z0-9_-]{20,})/g)];
  return keys.length ? keys[keys.length - 1][1] : undefined;
}

/**
 * Sets every key's limit (requests a minute) in Openinary's database to OPENINARY_API_KEY_RATE_LIMIT.
 * The API offers no way to change it, and Openinary reads it from there on each request: no restart.
 */
function applyRateLimit(env) {
  const value = envValue(env, 'OPENINARY_API_KEY_RATE_LIMIT');
  if (!value) {
    return 0;
  }
  if (!/^[1-9][0-9]*$/.test(value)) {
    console.error(`OPENINARY_API_KEY_RATE_LIMIT in ${ENV_FILE} must be a whole number above 0, not "${value}".`);
    return 1;
  }
  const sql = `UPDATE apikey SET rateLimitMax = ${value}, rateLimitTimeWindow = 60000 WHERE rateLimitMax IS NOT ${value} OR rateLimitTimeWindow IS NOT 60000; SELECT changes();`;
  try {
    const changed = execFileSync('docker', ['compose', 'exec', '-T', SERVICE, 'sqlite3', '/app/data/auth.db', sql], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
    if (changed !== '0') {
      console.log(`Openinary API keys now allow ${value} requests a minute (OPENINARY_API_KEY_RATE_LIMIT).`);
    }
  } catch (error) {
    console.warn(`Could not set the Openinary API key rate limit: ${String(error.stderr || error.message).trim()}`);
  }
  return 0;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks Openinary for the key's list of keys: 'valid' with the list, 'invalid', or 'unknown' (unreachable, wrong URL). */
async function checkKey(apiUrl, key) {
  if (!key) {
    return { state: 'invalid' };
  }
  try {
    const response = await fetch(`${apiUrl}/api-keys/list`, { headers: { Authorization: `Bearer ${key}` } });
    if (response.ok) {
      const body = await response.json().catch(() => ({}));
      return { state: 'valid', keys: body.keys || body.apiKeys || [] };
    }
    if (response.status === 401 || response.status === 403) {
      return { state: 'invalid' };
    }
    return { state: 'unknown', reason: `HTTP ${response.status} from ${apiUrl}/api-keys/list (OPENINARY_URL must end in /api)` };
  } catch (error) {
    return { state: 'unknown', reason: `${apiUrl} is unreachable (${error.cause?.code || error.message})` };
  }
}

/** The list entry of this key: Openinary shows only each key's first characters (`start`). */
function entryOf(keys, key) {
  return keys.find((entry) => entry.start && key.startsWith(entry.start));
}

function warnIfExpiring(keys, key) {
  const expiresAt = entryOf(keys, key)?.expiresAt;
  if (!expiresAt) {
    return;
  }
  const days = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 86400000);
  if (days <= WARN_DAYS) {
    console.warn(`The Openinary API key expires on ${expiresAt.slice(0, 10)} (${days} days): run \`make openinary-key-renew\`.`);
  }
}

function noKeyHelp() {
  return (
    `Create one in the Openinary dashboard: open ${DASHBOARD}, sign in (${ADMIN_LOGIN}), go to API keys,\n` +
    `and put the key into ${ENV_FILE} as OPENINARY_API_KEY. Or start Openinary on fresh data so it prints a new one:\n` +
    `  docker compose rm -sf ${SERVICE}, delete the .data/openinary/data folder, then make up`
  );
}

async function keep(env, apiUrl) {
  const existing = envValue(env, 'OPENINARY_API_KEY');
  const current = await checkKey(apiUrl, existing);
  if (current.state === 'valid') {
    console.log(`OPENINARY_API_KEY in ${ENV_FILE} works.`);
    warnIfExpiring(current.keys, existing);
    return 0;
  }

  // On fresh data Openinary prints the key a moment after it starts.
  let logged = keyFromLogs();
  for (const start = Date.now(); !logged && Date.now() - start < WAIT_MS; logged = keyFromLogs()) {
    await sleep(2000);
  }

  if (current.state === 'unknown') {
    // Can't check: keep what .env has, else take the logged key.
    if (existing || !logged) {
      console.warn(`Could not check OPENINARY_API_KEY: ${current.reason}.${existing ? ' Leaving it as is.' : ''}`);
      return existing ? 0 : 1;
    }
  } else if (!logged || logged === existing || (await checkKey(apiUrl, logged)).state === 'invalid') {
    console.error(
      `OPENINARY_API_KEY in ${ENV_FILE} is ${existing ? 'not accepted by Openinary' : 'empty'}, and its log has no working key.`
    );
    console.error(noKeyHelp());
    return 1;
  }

  saveKey(env, logged);
  console.log(`Saved the Openinary API key from its log to ${ENV_FILE} (OPENINARY_API_KEY).`);
  return 0;
}

async function renew(env, apiUrl) {
  const existing = envValue(env, 'OPENINARY_API_KEY');
  const current = await checkKey(apiUrl, existing);
  if (current.state !== 'valid') {
    console.error(
      current.state === 'unknown'
        ? `Cannot renew: ${current.reason}.`
        : `Cannot renew: OPENINARY_API_KEY in ${ENV_FILE} is ${existing ? 'not accepted by Openinary' : 'empty'}.\n${noKeyHelp()}`
    );
    return 1;
  }

  const name = `refchat ${new Date().toISOString().slice(0, 10)}`;
  const response = await fetch(`${apiUrl}/api-keys/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${existing}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  const body = await response.json().catch(() => ({}));
  const key = body.apiKey?.key;
  if (!response.ok || !key) {
    console.error(`Openinary did not create a key: HTTP ${response.status} ${JSON.stringify(body)}`);
    return 1;
  }

  saveKey(env, key);
  const old = entryOf(current.keys, existing);
  console.log(
    `Created the Openinary API key "${name}" (valid until ${String(body.apiKey.expiresAt).slice(0, 10)}) and saved it to ${ENV_FILE}.`
  );
  console.log(
    `The old key${old ? ` "${old.name}"` : ''} stays valid until it expires, so a running backend keeps working.\n` +
      `Restart the backend so it reads the new key (make up, or restart make dev), then delete the old key under API keys at ${DASHBOARD} if you like.`
  );
  return 0;
}

async function main() {
  if (!fs.existsSync(ENV_PATH)) {
    console.error(`${ENV_FILE} not found: run \`make env\` first.`);
    return 1;
  }
  const env = fs.readFileSync(ENV_PATH, 'utf8');
  const apiUrl = (envValue(env, 'OPENINARY_URL') || 'http://localhost:4000/api').replace(/\/+$/, '');
  const code = await (process.argv.includes('--renew') ? renew(env, apiUrl) : keep(env, apiUrl));
  return code === 0 ? applyRateLimit(env) : code;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
