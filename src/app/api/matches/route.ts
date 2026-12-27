import { handle } from "@/server/http";
import { listMatches } from "@/server/matchService";

export async function GET() {
  return handle(async () => {
    const matches = await listMatches();
    return Response.json({ matches });
  });
}
