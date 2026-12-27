import { z } from "zod";
import { handle, parseWith, readJson } from "@/server/http";
import { askMatch } from "@/server/insights";

const bodySchema = z.object({
  question: z.string().trim().min(1, "Question cannot be empty").max(500, "Question is too long"),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = parseWith(bodySchema, await readJson(req));
    const answer = await askMatch(id, body.question);
    return Response.json({ answer });
  });
}
