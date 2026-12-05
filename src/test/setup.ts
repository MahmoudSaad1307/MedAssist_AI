import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';

let consoleErrors: string[] = [];
beforeEach(() => {
  consoleErrors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map((value) => String(value)).join(' '));
  });
});

// Automatically cleanup after each test
afterEach(() => {
  cleanup();
  const capturedErrors = [...consoleErrors];
  vi.restoreAllMocks();
  expect(capturedErrors, 'console.error must remain silent during tests').toEqual([]);
});

// Mock window.matchMedia for theme/responsive testing in JSDOM
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  // Mock HTMLMediaElement play/pause for AudioPlayer testing
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
}

