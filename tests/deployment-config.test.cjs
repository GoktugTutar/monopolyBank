const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

function check(overrides) {
  const env = { ...process.env };
  delete env.VERCEL;
  delete env.NEXT_PUBLIC_SOCKET_URL;
  Object.assign(env, overrides);
  return spawnSync(process.execPath, ['scripts/check-production-config.cjs'], { env, encoding: 'utf8' });
}
test('local builds do not require a cloud backend', () => assert.equal(check({}).status, 0));
test('Vercel refuses to publish without a public HTTPS backend configuration', () => {
  for (const value of ['', 'http://game.example.com', 'https://192.168.1.9:3001', 'https://localhost:3001', 'https://10.0.0.3', 'invalid', 'https://user:password@example.com']) {
    const result = check({ VERCEL: '1', NEXT_PUBLIC_SOCKET_URL: value });
    assert.equal(result.status, 1, value);
    assert.match(result.stderr, /Deployment stopped/);
    assert.doesNotMatch(result.stderr, /user:password/);
  }
});
test('Vercel accepts a configured public HTTPS backend', () => {
  assert.equal(check({ VERCEL: '1', NEXT_PUBLIC_SOCKET_URL: 'https://backend.example.com' }).status, 0);
});
