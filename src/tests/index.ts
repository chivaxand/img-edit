import { runLinalgTests } from './linalg-tests';
import { runImageTests } from './lib-image';
import { runIcoCodecTests } from './ico-codec-tests';
import { runTextLayoutTests } from './text-layout-tests';
import { runCommandsTests } from './commands-tests';
import { runImportLayerTests } from './import-layers';
import { runFilterParamsTests } from './filter-params-tests';
import { runFilterPixelsTests } from './filter-pixels-tests';
import { runRandomTests } from './random-tests';
import { runExemplarFillTests } from './exemplar-fill-tests';
import { type TestConfig, type TestEnv, type TestResult, logTest } from './test-helpers';

export * from './test-helpers';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const Tests = {
    config: { showPassDetails: false } as TestConfig,
    total: 0,
    failed: 0,
    passed: 0,
    log: logTest,

    test(name: string, fn: () => TestResult) {
        this.total++;
        const start = now();
        try {
            const res = fn();
            const ms = now() - start;
            if (res.pass) {
                this.passed++;
                this.log('pass', name, this.config.showPassDetails ? res.details : undefined, ms);
            } else {
                this.failed++;
                this.log('fail', name, res.details, ms);
            }
        } catch (e) {
            this.failed++;
            this.log('error', name, e, now() - start);
        }
    },

    run(env: TestEnv = {}): boolean {
        this.total = 0;
        this.failed = 0;
        this.passed = 0;
        const start = now();

        this.log('header', 'STARTING TESTS');

        runLinalgTests(this);
        runImageTests(this);
        runIcoCodecTests(this, env);
        runTextLayoutTests(this);
        runCommandsTests(this);
        runImportLayerTests(this, env);
        runFilterParamsTests(this);
        runFilterPixelsTests(this);
        runRandomTests(this);
        runExemplarFillTests(this);

        const ms = now() - start;
        this.log('divider');
        if (this.failed > 0) {
            this.log('fail', `TESTS FAILED: ${this.failed} out of ${this.total} failed.`, undefined, ms);
        } else {
            this.log('pass', `ALL TESTS PASSED: ${this.passed}/${this.total}`, undefined, ms);
        }
        return this.failed === 0;
    }
};
