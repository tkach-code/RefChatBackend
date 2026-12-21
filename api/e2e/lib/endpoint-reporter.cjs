// Jest loads reporters with Node's own TypeScript support, which can't load the endpoint check
// (lib/endpoint-report.ts): this shim loads it through tsx. See endpoint-report.ts for what it does.
const { require: tsxRequire } = require('tsx/cjs/api');

const { onRunComplete } = tsxRequire('./endpoint-report.ts', __filename);

module.exports = class EndpointReporter {
  constructor(globalConfig) {
    this.globalConfig = globalConfig;
    this.error = undefined;
  }

  onRunComplete(_contexts, results) {
    this.error = onRunComplete(this.globalConfig, results);
  }

  getLastError() {
    return this.error;
  }
};
