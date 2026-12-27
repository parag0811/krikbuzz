import { handle, HttpError } from "@/server/http";
import { prisma } from "@/server/db";
import { getOptionalUser } from "@/server/auth";
import { getMatchDetail, matchSummary, predictionView } from "@/server/matchService";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const match = await getMatchDetail(id);
    if (!match) throw new HttpError(404, "Match not found");

    const user = await getOptionalUser(req);
    const myPredictions = user
      ? (
          await prisma.prediction.findMany({
            where: { userId: user.id, matchId: id, cycle: match.cycle },
            orderBy: { createdAt: "desc" },
            take: 20,
          })
        ).map(predictionView)
      : undefined;

    return Response.json({
      match: {
        ...matchSummary(match),
        ...(myPredictions ? { myPredictions } : {}),
      },
    });
  });
}
