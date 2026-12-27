import { createServer } from "node:http";
import next from "next";

try {
  process.loadEnvFile?.();
} catch {
  // env vars may already be set by the platform
}

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => {
    handle(req, res);
  });

  server.on("upgrade", (req, socket, head) => {
    // WebSocket hub is wired up here in the realtime step.
    app.getUpgradeHandler()(req, socket, head);
  });

  server.listen(port, () => {
    console.log(
      `> Krikbuzz Live listening on http://localhost:${port} (${dev ? "development" : "production"})`,
    );
  });
});
