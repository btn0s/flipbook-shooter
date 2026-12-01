import { defineConfig } from "vite";
import { attachMatchServer } from "./server/transport.js";

function multiplayer(server) {
  if (server.httpServer) attachMatchServer(server.httpServer);
}

export default defineConfig({
  plugins: [
    {
      name: "quarry-match",
      configureServer: multiplayer,
      configurePreviewServer: multiplayer,
    },
  ],
  server: { host: "127.0.0.1", allowedHosts: [".getbb.app"] },
  preview: { allowedHosts: [".getbb.app"] },
});
