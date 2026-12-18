import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    proxy: {
      "/api": {
        target: "http://localhost:5000",
        changeOrigin: true,
        secure: false,
      },
      "/socket.io": {
        target: "http://localhost:5000",
        ws: true,
        changeOrigin: true,
        secure: false,
      },
    },
  },
  plugins: [react()],
  build: {
    sourcemap: process.env.SENTRY_UPLOAD_SOURCEMAPS === 'true' ? 'hidden' : false,
    chunkSizeWarningLimit: 800,
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter((dep) => !/(vendor-pdf|vendor-charts|vendor-dnd|vendor-sentry|vendor-sanitize)/.test(dep)),
    },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-utils',
              test: /(?:vite[\\/]preload-helper|commonjsHelpers|modulepreload-polyfill|[\\/]node_modules[\\/](clsx|tailwind-merge|class-variance-authority|tslib)[\\/])/,
              priority: 45,
            },
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/,
              priority: 40,
            },
            {
              name: 'vendor-sentry',
              test: /[\\/]node_modules[\\/]@sentry(-internal)?[\\/]/,
              priority: 35,
            },
            {
              name: 'vendor-query',
              test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-realtime',
              test: /[\\/]node_modules[\\/](socket\.io-client|engine\.io-client|engine\.io-parser|socket\.io-parser)[\\/]/,
              priority: 28,
            },
            {
              name: 'vendor-icons',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-sanitize',
              test: /[\\/]node_modules[\\/]dompurify[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-motion',
              test: /[\\/]node_modules[\\/](motion|framer-motion)[\\/]/,
              priority: 26,
            },
            {
              name: 'vendor-ui',
              test: /[\\/]node_modules[\\/](@radix-ui|cmdk|vaul)[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-dnd',
              test: /[\\/]node_modules[\\/]@dnd-kit[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-charts',
              test: /[\\/]node_modules[\\/](recharts|react-smooth|recharts-scale|d3-[^\\/]+|victory-vendor)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-pdf',
              test: /[\\/]node_modules[\\/](jspdf|html2canvas|canvg)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
