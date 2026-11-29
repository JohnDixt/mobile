import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// One id per build: compiled into the app, written to version.json and into the service worker,
// so an installed app can tell that a newer version has been published.
const VERSIONE = new Date().toISOString().replace(/\D/g, "").slice(0, 12);

function versione(): Plugin {
  return {
    name: "sacrilegon-versione",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ versione: VERSIONE }) });
    },
    writeBundle(opts) {
      const sw = resolve(opts.dir ?? "dist", "sw.js");
      writeFileSync(sw, readFileSync(sw, "utf8").replace("__VERSIONE__", VERSIONE));
    },
  };
}

// base "./" so the build works both at a domain root and under a GitHub Pages sub-path.
export default defineConfig({
  base: "./",
  define: { __VERSIONE__: JSON.stringify(VERSIONE) },
  plugins: [versione()],
});
