// The demo page and script exist and point at pages the portal has.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(__dirname, '..', '..', p), 'utf8');

describe('the demo', () => {
  it('starts with `npm run demo` in demo mode on its own port', () => {
    expect(JSON.parse(read('package.json')).scripts.demo).toMatch(/--mode demo --port 5192/);
  });
  it('its page links the harness with the looks and states a person would try, and no real address', () => {
    const page = read('e2e/demo.html');
    ['look=atlantic', 'theme=dark', 'empty', 'fail=stats,kyc', 'perms=users.view', '#/withdrawals'].forEach((x) => expect(page).toContain(x));
    expect(page).not.toMatch(/onrender\.com|azaman\.com/);
  });
  it('every page it links is a route of the portal', () => {
    const app = read('src/App.jsx') + read('src/components/desk/pages.js');
    ['withdrawals', 'war-room', 'business-kyb', 'fee-lab', 'money-settings'].forEach((r) => expect(app, r).toContain(r));
  });
});
