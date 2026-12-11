import test from 'node:test';

// Database integration cases must never inherit a developer's production URL.
const url = process.env.LEGION_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) || !/test/i.test(parsed.pathname)) {
    throw new Error('LEGION_TEST_DATABASE_URL must name a local database containing "test".');
  }
  process.env.DATABASE_URL = url;
}
export const dbTest = (name, fn) => test(name, { skip: !url }, fn);
