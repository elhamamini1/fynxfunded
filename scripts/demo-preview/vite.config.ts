// Local preview of the landing page and the demo terminal with made-up prices, without a login:
// `npx vite --config scripts/demo-preview/vite.config.ts`, then open /trade or /trade/demo.
// Never deployed: the production build only uses the root index.html.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
const here = (f: string) => path.resolve(__dirname, f);
export default defineConfig({
  root: __dirname, publicDir: here("../../public"),
  server: { host: "127.0.0.1", port: 5198 },
  plugins: [react()],
  resolve: { alias: [
    { find: "@/contexts/AuthContext", replacement: here("stubs.ts") }, { find: "@/lib/firebase", replacement: here("stubs.ts") }, { find: "firebase/firestore", replacement: here("stubs.ts") },
    { find: "@", replacement: here("../../src") },
  ] },
  css: { postcss: here("../..") },
});
