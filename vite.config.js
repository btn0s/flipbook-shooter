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
  server: { allowedHosts: [".getbb.app"] },
  preview: { allowedHosts: [".getbb.app"] },
});
