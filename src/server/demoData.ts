export type TeamInfo = {
  name: string;
  short: string;
  players: string[];
};

export const DEMO_MATCH_ID = "demo";
export const DEMO_MATCH_NAME = "Mumbai Falcons vs Chennai Lions";
export const DEMO_TEAMS: TeamInfo[] = [
  {
    name: "Mumbai Falcons",
    short: "MUM",
    players: ["R. Sharma", "A. Patel", "V. Kohli", "S. Iyer", "D. Karthik", "K. Pandya"],
  },
  {
    name: "Chennai Lions",
    short: "CHE",
    players: ["R. Gaikwad", "D. Conway", "S. Samson", "R. Jadeja", "M. Dhoni", "S. Curran"],
  },
];
