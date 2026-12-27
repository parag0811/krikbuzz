import { z } from "zod";
import { prisma } from "@/server/db";
import { HttpError, handle, parseWith, readJson } from "@/server/http";
import { hashPassword, signToken, toPublicUser } from "@/server/auth";
import { isPrismaError } from "@/server/matchService";

const bodySchema = z.object({
  email: z.string().trim().min(3).max(200).email(),
  password: z.string().min(6).max(200),
  name: z.string().trim().min(1).max(60),
});

export async function POST(req: Request) {
  return handle(async () => {
    const body = parseWith(bodySchema, await readJson(req));
    const email = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw new HttpError(409, "Email is already registered");

    try {
      const user = await prisma.user.create({
        data: {
          email,
          name: body.name,
          passwordHash: await hashPassword(body.password),
          role: "fan",
        },
      });
      const token = await signToken(user);
      return Response.json({ token, user: toPublicUser(user) }, { status: 201 });
    } catch (err) {
      if (isPrismaError(err, "P2002")) {
        throw new HttpError(409, "Email is already registered");
      }
      throw err;
    }
  });
}
