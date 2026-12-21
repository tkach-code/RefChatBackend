import fs from 'fs';
import path from 'path';
import type { AggregatedResult } from '@jest/test-result';
import type { Config } from '@jest/types';
import type { RecordedRequest } from './client';
import { E2E_DIR, RESULTS_DIR } from './config';
import { buildReport, formatReport } from './endpoints';

/**
 * Runs after the e2e suite (through lib/endpoint-reporter.cjs): prints one line per endpoint of the API,
 * whether the tests that call it passed and whether api/endpoints/*.http has a request for it, and
 * writes the same to .results/endpoints.txt. On a full run (all test files, no -t filter) an endpoint
 * that is untested or failing, or out of step with the .http files, fails the run: the returned error.
 */
export function onRunComplete(globalConfig: Config.GlobalConfig, results: AggregatedResult): Error | undefined {
  const key = (file: string, name: string): string => `${path.resolve(file)}::${name}`;
  const testStatus = new Map<string, string>();
  const fileRan = new Map<string, boolean>();
  for (const file of results.testResults) {
    fileRan.set(path.resolve(file.testFilePath), !file.testExecError && file.numPassingTests > 0);
    for (const test of file.testResults) {
      testStatus.set(key(file.testFilePath, test.fullName), test.status);
    }
  }
  const testPassed = (request: RecordedRequest): boolean => {
    if (!request.testPath) {
      return true;
    }
    // Requests made in beforeAll/afterAll belong to no test: they count as passed when the file ran.
    return request.testName
      ? testStatus.get(key(request.testPath, request.testName)) === 'passed'
      : fileRan.get(path.resolve(request.testPath)) === true;
  };

  const report = buildReport(testPassed);
  const { text, problems } = formatReport(report, process.stdout.isTTY === true);
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(RESULTS_DIR, 'endpoints.txt'), `${formatReport(report, false).text}\n`);
  console.log(`\n${text}\n`);

  const allFiles = fs.readdirSync(path.join(E2E_DIR, 'tests')).filter((file) => file.endsWith('.e2e.ts')).length;
  if (results.numTotalTestSuites !== allFiles || globalConfig.testNamePattern) {
    console.log('Partial run (some test files, or a -t filter): the endpoint check does not fail it.\n');
    return undefined;
  }
  return problems.length ? new Error(`Endpoint check: ${problems.length} problem(s), listed above`) : undefined;
}
