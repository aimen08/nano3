import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error - plain ESM module without types
import { createApiMiddleware } from "./server/gemini.mjs";

function nanoBananaApi(env: Record<string, string>): Plugin {
  const middleware = createApiMiddleware({
    rootDir: process.cwd(),
    getServerKey: () => env.GEMINI_API_KEY || env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "",
  });
  return {
    name: "nano-banana-api",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), nanoBananaApi(env)],
    server: { host: "127.0.0.1", port: 5173, watch: { ignored: ["**/generations/**"] } },
  };
});
