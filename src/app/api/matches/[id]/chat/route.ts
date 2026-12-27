import { z } from "zod";
import { prisma } from "@/server/db";
import { bus } from "@/server/bus";
import { handle, HttpError, parseWith, readJson } from "@/server/http";
import { requireUser } from "@/server/auth";
import { checkChatRateLimit, chatView } from "@/server/chat";
import { moderateMessage } from "@/server/moderation";

const bodySchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty").max(300, "Message is too long"),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const user = await requireUser(req);
    const body = parseWith(bodySchema, await readJson(req));

    const match = await prisma.match.findUnique({ where: { id }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const limit = checkChatRateLimit(`${id}:${user.id}`);
    if (!limit.allowed) {
      return Response.json(
        { error: `Rate limit exceeded. Try again in ${limit.retryAfterSec} seconds.` },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    const verdict = await moderateMessage(body.text);
    if (!verdict.allowed) {
      return Response.json(
        { error: `Message blocked: ${verdict.reason}`, reason: verdict.reason },
        { status: 422 },
      );
    }

    const saved = await prisma.chatMessage.create({
      data: { matchId: id, userId: user.id, text: body.text },
      include: { user: { select: { id: true, name: true } } },
    });
    const message = chatView(saved);
    bus.emit("chat", { type: "chat", matchId: id, message });
    return Response.json({ message }, { status: 201 });
  });
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const match = await prisma.match.findUnique({ where: { id }, select: { id: true } });
    if (!match) throw new HttpError(404, "Match not found");

    const url = new URL(req.url);
    const limitRaw = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 200) : 50;

    const rows = await prisma.chatMessage.findMany({
      where: { matchId: id },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { user: { select: { id: true, name: true } } },
    });
    return Response.json({ messages: rows.reverse().map(chatView) });
  });
}
