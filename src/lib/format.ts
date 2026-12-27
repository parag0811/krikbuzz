export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ballSymbol(ball: { wicket: boolean; extraType: string | null; runs: number }): string {
  if (ball.wicket) return "W";
  if (ball.extraType === "wide") return "Wd";
  return String(ball.runs);
}

export function battingTeamName(teams: { short: string; name: string }[], innings: number): string {
  return teams[Math.min(Math.max(innings, 1), teams.length) - 1]?.name ?? "Batting team";
}

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}
