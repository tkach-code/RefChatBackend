// Runs the test files in file-name order (01-health ... 10-chat), the order of api/endpoints/*.http.
const Sequencer = require('@jest/test-sequencer').default;

module.exports = class FileNameSequencer extends Sequencer {
  sort(tests) {
    return [...tests].sort((a, b) => a.path.localeCompare(b.path));
  }
};
