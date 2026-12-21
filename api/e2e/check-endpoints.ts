import { buildReport, formatReport } from './lib/endpoints';

// Static check, without running the suite: every route of the API against api/endpoints/*.http, and
// against the requests of the last e2e run (if any). `make e2e-check` / `npm run e2e:check`.
const { text, problems } = formatReport(buildReport(), process.stdout.isTTY === true);
console.log(text);
// Routes the last run did not call are reported, not failed: run `make e2e` for the full check.
const failing = problems.filter((problem) => !problem.includes('e2e'));
process.exitCode = failing.length ? 1 : 0;
