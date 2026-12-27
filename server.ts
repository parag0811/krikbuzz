import { createServer } from "node:http";
import next from "next";
import { attachHub } from "./src/server/hub";
import { ensureDemoMatch, seedAdmin } from "./src/server/matchService";
import { startSimulator } from "./src/server/simulate";

try {
  process.loadEnvFile?.();
} catch {
  // env vars may already be set by the platform
}

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const app = next({ dev });
const handle = app.getRequestHandler();

async function boot() {
  await app.prepare();

  try {
    await ensureDemoMatch();
    await seedAdmin();
  } catch (err) {
    console.error("[boot] database setup failed:", err instanceof Error ? err.message : err);
  }

  const server = createServer((req, res) => {
    handle(req, res);
  });

  attachHub(server, app.getUpgradeHandler());

  server.listen(port, () => {
    console.log(
      `> Krikbuzz Live listening on http://localhost:${port} (${dev ? "development" : "production"})`,
    );
  });

  startSimulator();
}

boot().catch((err) => {
  console.error("[boot] failed:", err);
  process.exit(1);
});
