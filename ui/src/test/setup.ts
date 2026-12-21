// Vitest setup: jest-dom matchers (toBeInTheDocument, ...) and a clean DOM after each test.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// jsdom has no modal dialogs: enough of HTMLDialogElement for components/Dialog.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

// No test reaches a real server: a request a test didn't fake fails as if offline (fakeApi replaces this).
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      throw new TypeError(`No reply faked for ${String(input)}`);
    })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
