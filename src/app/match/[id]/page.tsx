import { MatchCentre } from "@/components/MatchCentre";

export const metadata = {
  title: "Mumbai Falcons vs Chennai Lions · Krikbuzz Live",
};

export default async function MatchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="flex min-h-dvh w-full flex-1 flex-col">
      <MatchCentre matchId={id} />
    </div>
  );
}
