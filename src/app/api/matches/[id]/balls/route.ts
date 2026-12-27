import { handle, HttpError } from "@/server/http";
import { getBallsSince } from "@/server/matchService";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const url = new URL(req.url);

    const sinceRaw = url.searchParams.get("since");
    let since = 0;
    if (sinceRaw !== null && sinceRaw !== "") {
      const parsed = Number(sinceRaw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new HttpError(400, "since must be a non-negative number");
      }
      since = Math.floor(parsed);
    }

    const limitRaw = url.searchParams.get("limit");
    let limit: number | undefined;
    if (limitRaw !== null && limitRaw !== "") {
      const parsed = Number(limitRaw);
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new HttpError(400, "limit must be a positive number");
      }
      limit = Math.floor(parsed);
    }

    const balls = await getBallsSince(id, since, limit);
    return Response.json({ balls });
  });
}
