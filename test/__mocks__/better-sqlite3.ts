// Mock sql.js for unit tests (replaces better-sqlite3)
import { vi } from 'vitest';

const mockDb = {
  run: vi.fn(),
  exec: vi.fn(),
  prepare: vi.fn(() => ({
    run: vi.fn(),
    get: vi.fn(),
    all: vi.fn(() => []),
    free: vi.fn(),
  })),
  export: vi.fn(() => new Uint8Array()),
  close: vi.fn(),
};

const initSqlJs = vi.fn().mockResolvedValue({
  Database: vi.fn(() => mockDb),
});

export default initSqlJs;
