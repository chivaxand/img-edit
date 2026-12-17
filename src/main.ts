// Load standalone core libraries first
import { Lib } from '~/libs/index';

// Load core application framework
import { App } from '~/app';
import { Menu } from '~/ui/menu';
import { Commands } from '~/core/commands';
import { runFilter } from '~/ui/filter-dialog';
import { Shell } from '~/ui/shell';
import { FilterWorker, startFilterWorker } from '~/core/filter-worker';

// Load plugins
import '~/layer-types/index';
import '~/actions/index';
import '~/filters/index';
import '~/tools/index';

// Load testing suites
import { Tests } from '~/tests/index';

// The same bundle runs as the filter worker (core/filter-worker.ts): no page there, filters are registered above
if (typeof window === "undefined" && typeof (globalThis as any).WorkerGlobalScope === "function") {
    startFilterWorker();
}

// Initialize the application when the browser is ready
if (typeof window !== "undefined") {
    // Read while the bundle runs: the worker starts the same script (null for native modules: the module entry is used)
    FilterWorker.setSource(document.currentScript as HTMLScriptElement | null);
    window.addEventListener("DOMContentLoaded", () => {
        App.init(Shell);
        Commands.loadUserKeys();   // the user's shortcuts; commands registered later (filters) bind them at register
        Menu.init(runFilter);   // after App.init: plugins and formats have registered their items
        setTimeout(() => FilterWorker.warmUp(), 1000);
    });
    
    // Expose globally for console debugging
    (window as any).App = App;
    (window as any).Tests = Tests;
    (window as any).Lib = Lib;
}
