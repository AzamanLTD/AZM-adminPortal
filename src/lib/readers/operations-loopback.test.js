import { expect, it } from 'vitest';
import { readServiceOperations } from './ops';

it.skipIf(process.env.OPERATIONS_LAB !== '1')('reads the batch submitted by Flutter through the operations API', async () => {
  const { API_BASE_URL } = await import('../apiBase');
  expect(API_BASE_URL).toBe('http://127.0.0.1:53135');
  const { admin, setAccessToken } = await import('../api');
  try {
    setAccessToken('lab-admin');
    const value = readServiceOperations(await admin.serviceOperations());
    expect(value.client).toEqual({ reports: 1, frames: 240, slowFrames: 7, opened: 3, suggested: 2, accepted: 1, failed: 1 });
    expect(value.rows).toEqual([]);
  } finally {
    setAccessToken(null);
  }
});
