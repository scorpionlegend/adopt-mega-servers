import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// The build lands in adopt-mega-app/ because that is Capacitor's webDir and the
// directory the Pages workflow publishes. A relative base is required: the app is
// served from /adopt-mega-servers/ on Pages and from capacitor://localhost on
// device, so absolute /assets paths would 404 in both.
const OUT_DIR = "adopt-mega-app";

function walk(dir: string, root: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, root, acc);
    else acc.push(relative(root, full).split(sep).join("/"));
  }
  return acc;
}

// The service worker precaches the app shell. Bundle filenames are content-hashed,
// so the list cannot be written by hand. This injects the real emitted filenames
// into the placeholder left in public/sw.js after the bundle is written.
function precacheManifest(): Plugin {
  return {
    name: "ams-precache-manifest",
    apply: "build",
    closeBundle() {
      const swPath = join(OUT_DIR, "sw.js");
      let sw: string;
      try {
        sw = readFileSync(swPath, "utf8");
      } catch {
        return;
      }
      if (!sw.includes("__PRECACHE__")) return;
      const files = walk(OUT_DIR, OUT_DIR).filter(
        (f) => f !== "sw.js" && !f.endsWith(".map"),
      );
      const list = ["./", ...files].map((f) => JSON.stringify(f)).join(",");
      writeFileSync(swPath, sw.replace("__PRECACHE__", `[${list}]`));
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  base: "./",
  publicDir: "public",
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    target: "es2020",
    assetsDir: "assets",
  },
  server: {
    port: 5173,
  },
});
