import { z } from "zod";
import { prisma } from "@/server/db";
import { HttpError, handle, parseWith, readJson } from "@/server/http";
import { requireUser } from "@/server/auth";
import { BUCKETS, OVERS_PER_INNINGS, nextPrediction, parseBucket } from "@/server/cricket";
import { isPrismaError, predictionView } from "@/server/matchService";

const bodySchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(OVERS_PER_INNINGS),
  bucket: z.unknown(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const user = await requireUser(req);
    const body = parseWith(bodySchema, await readJson(req));
    const bucketIndex = parseBucket(body.bucket);
    if (bucketIndex === null) {
      throw new HttpError(400, 'bucket must be one of "0-5", "6-10", "11+" or 0, 1, 2');
    }

    try {
      const prediction = await prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${id} FOR UPDATE`;
          const match = await tx.match.findUnique({ where: { id } });
          if (!match) throw new HttpError(404, "Match not found");

          const window = nextPrediction(match);
          if (!window || window.innings !== body.innings || window.over !== body.over) {
            throw new HttpError(409, "Prediction window is closed for that over");
          }

          return tx.prediction.create({
            data: {
              userId: user.id,
              matchId: id,
              cycle: match.cycle,
              innings: body.innings,
              over: body.over,
              bucketIndex,
              bucket: BUCKETS[bucketIndex],
            },
          });
        },
        { timeout: 15000, maxWait: 10000 },
      );

      return Response.json({ prediction: predictionView(prediction) }, { status: 201 });
    } catch (err) {
      if (isPrismaError(err, "P2002")) {
        throw new HttpError(409, "You already predicted this over");
      }
      throw err;
    }
  });
}
