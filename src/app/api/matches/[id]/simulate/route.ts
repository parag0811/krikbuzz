import { handle } from "@/server/http";
import { requireAdmin } from "@/server/auth";
import { recordBall } from "@/server/matchService";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireAdmin(req);
    const { id } = await params;
    const result = await recordBall(id);
    return Response.json({ ball: result.message });
  });
}
