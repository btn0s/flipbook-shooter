import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import { attachMatchServer } from "./transport.js";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 47831);
const app = createServer(sirv(root, { etag: true }));
attachMatchServer(app);
app.listen(port, host, () =>
  console.log(`Match server on http://${host}:${port}`),
);
