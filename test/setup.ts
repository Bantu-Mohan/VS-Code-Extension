// Global test setup for Vitest
// Runs before every test file

import { vi } from 'vitest';

// Prevent accidental real network calls in unit tests
vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch() is not allowed in unit tests — use mocks')));

// Silence logger output during tests
vi.mock('./utils/logger', () => ({
  Logger: {
    getInstance: () => ({
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      show: vi.fn(),
      dispose: vi.fn(),
      setLevel: vi.fn(),
    }),
  },
}));
