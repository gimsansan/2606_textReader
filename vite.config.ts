import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["textReader.png"],
      manifest: {
        name: "Text Reader Dashboard",
        short_name: "TextReader",
        description: "Browser-only text frequency visualizer",
        theme_color: "#172033",
        background_color: "#eef2f7",
        display: "standalone",
        lang: "ko",
        start_url: "/",
        icons: [
          {
            src: "textReader.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "textReader.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "textReader.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
      },
    }),
  ],
});
