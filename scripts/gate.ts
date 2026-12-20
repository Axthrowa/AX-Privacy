import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { BRAVE_PATH } from '../e2e/fixtures.ts';

/**
 * Release gate, run by `npm run release` before packing: sign-in windows and boxes must open, and
 * pop-ups, pop-unders and tab-unders must not. Brave where it is installed, Chromium elsewhere (CI).
 */
const project = existsSync(BRAVE_PATH) ? 'brave' : 'chromium';
const cli = 'node_modules/@playwright/test/cli.js';
const args = [cli, 'test', 'login-flows', 'login-boxes', 'adblock', '--project', project];
process.exit(spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 1);
