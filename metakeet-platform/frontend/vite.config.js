import process from "node:process";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  let proxyTarget = "http://127.0.0.1:5060";
  if (env.VITE_API_PROXY_TARGET) {
    proxyTarget = env.VITE_API_PROXY_TARGET;
  } else if (env.VITE_API_BASE_URL && /^https?:\/\//i.test(env.VITE_API_BASE_URL)) {
    try {
      proxyTarget = new URL(env.VITE_API_BASE_URL).origin;
    } catch {
      proxyTarget = "http://127.0.0.1:5060";
    }
  }

  return {
    plugins: [react()],
    server: {
      host: true,
      port: 5174,
      proxy: {
        "/api": {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
