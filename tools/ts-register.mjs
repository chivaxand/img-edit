// `node --import ./tools/ts-register.mjs src/x.ts` runs TypeScript with the project's import rules (tools/ts-hooks.mjs).
import { register } from 'node:module';

register('./ts-hooks.mjs', import.meta.url);
