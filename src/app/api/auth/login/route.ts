import { z } from "zod";
import { prisma } from "@/server/db";
import { HttpError, handle, parseWith, readJson } from "@/server/http";
import { signToken, toPublicUser, verifyPassword } from "@/server/auth";

const bodySchema = z.object({
  email: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  return handle(async () => {
    const body = parseWith(bodySchema, await readJson(req));
    const email = body.email.toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw new HttpError(401, "Invalid email or password");

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) throw new HttpError(401, "Invalid email or password");

    const token = await signToken(user);
    return Response.json({ token, user: toPublicUser(user) });
  });
}
