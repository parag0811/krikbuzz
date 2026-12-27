import { prisma } from "./db";
import { DEMO_MATCH_ID } from "./demoData";
import { ensureDemoMatch, recordBall, resetDemoCycle } from "./matchService";

const g = globalThis as unknown as {
  __krikSimStarted?: boolean;
  __krikSimTimer?: NodeJS.Timeout;
};

const BREAK_PAUSE_MS = 5000;

export function startSimulator(): void {
  if (g.__krikSimStarted) return;
  g.__krikSimStarted = true;

  const envInterval = Number(process.env.SIM_INTERVAL_MS);
  const interval =
    Number.isFinite(envInterval) && envInterval >= 200 ? Math.min(envInterval, 2500) : 2000;

  const tick = async () => {
    const startedAt = Date.now();
    try {
      const match = await prisma.match.findUnique({ where: { id: DEMO_MATCH_ID } });
      if (!match) {
        await ensureDemoMatch();
      } else if (match.status === "live") {
        await recordBall(DEMO_MATCH_ID);
      } else if (
        match.status === "break" &&
        Date.now() - match.updatedAt.getTime() >= BREAK_PAUSE_MS
      ) {
        await resetDemoCycle(DEMO_MATCH_ID);
      }
    } catch (err) {
      console.error("[simulator]", err instanceof Error ? err.message : err);
    } finally {
      const delay = Math.max(0, startedAt + interval - Date.now());
      g.__krikSimTimer = setTimeout(tick, delay);
    }
  };

  g.__krikSimTimer = setTimeout(tick, 800);
}
