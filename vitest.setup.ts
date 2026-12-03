import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';

process.env.JWT_SECRET ??= 'secret-de-test-0123456789abcdef0123456789';
// Clau de 32 bytes només per a les proves.
process.env.DATA_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

afterEach(() => {
  vi.restoreAllMocks();
});
