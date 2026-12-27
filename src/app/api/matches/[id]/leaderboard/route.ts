import { prisma } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const match = await prisma.match.findUnique({ where: { id }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const totals = await prisma.prediction.groupBy({
      by: ["userId"],
      where: { matchId: id, scored: true },
      _sum: { points: true },
      _count: { _all: true },
    });

    const correctRows = await prisma.prediction.groupBy({
      by: ["userId"],
      where: { matchId: id, scored: true, points: 10 },
      _count: { _all: true },
    });
    const correctMap = new Map(correctRows.map((row) => [row.userId, row._count._all]));

    const users = await prisma.user.findMany({
      where: { id: { in: totals.map((row) => row.userId) } },
      select: { id: true, name: true },
    });
    const nameMap = new Map(users.map((user) => [user.id, user.name]));

    const leaderboard = totals
      .map((row) => ({
        userId: row.userId,
        name: nameMap.get(row.userId) ?? "Fan",
        points: row._sum.points ?? 0,
        correct: correctMap.get(row.userId) ?? 0,
        predictions: row._count._all,
      }))
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.correct - a.correct ||
          a.name.localeCompare(b.name) ||
          a.userId.localeCompare(b.userId),
      )
      .slice(0, 50)
      .map((row, index) => ({ rank: index + 1, ...row }));

    return Response.json({ leaderboard });
  });
}
