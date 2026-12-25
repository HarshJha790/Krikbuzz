import { z } from "zod";
export const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z
    .string()
    .min(8)
    .refine((p) => new TextEncoder().encode(p).length <= 72),
});
export const signup = credentials.extend({ name: z.string().trim().min(1).max(32) });
export type User = { id: string; name: string; email: string; role: "fan" | "admin" };
export type CodeRequest = { requiresCode: true; retryAfter: number };
export type Session = { user: User; token: string };
export const buckets = ["0-5", "6-10", "11+"] as const;
export const prediction = z.object({
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(20),
  bucket: z.enum(buckets),
});
export type Prediction = z.infer<typeof prediction>;
export const teams = ["Mumbai Tigers", "Delhi Falcons"] as const;
export type Play = {
  runs: number;
  extra?: "wide" | "no-ball" | "bye" | "leg-bye";
  extras: number;
  wicket?: "bowled" | "caught";
};
export type Score = {
  innings: number;
  legalBalls: number;
  deliveryOver?: number;
  runs: number;
  wickets: number;
  overs: string;
  rate: number;
  target?: number;
  first?: { runs: number; wickets: number; overs: string };
  required?: number;
  overRuns: number;
  ended: boolean;
  finished: boolean;
};
export type Facts = Play & {
  innings: number;
  over: number;
  ball: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  playerOut?: string;
  legal: boolean;
};
export type Ball = Facts & {
  type: "ball";
  matchId: string;
  seq: number;
  cycle: number;
  timestamp: number;
  score: Score;
  commentary: string;
  source: "template" | "llm";
  key: string;
};
export type Match = {
  summary?: string[];
  id: string;
  seq: number;
  cycle: number;
  score: Score;
  recent: Ball[];
};
export function nextOver(s: Score) {
  if (s.finished) return null;
  if (s.ended) return { innings: 2, over: 1 };
  const over = (s.deliveryOver ?? Math.ceil(s.legalBalls / 6)) + 1;
  return over > 20 ? null : { innings: s.innings, over };
}
export type Rank = { id: string; name: string; points: number; rank: number };
export type Board = {
  cycle: number;
  leaderboard: Rank[];
  me: Rank | null;
  picks: (Prediction & { cycle: number; points: number | null })[];
};
export type FanProfile = {
  id: string;
  name: string;
  medals: { gold: number; silver: number; bronze: number };
  recent: { cycle: number; points: number; rank: number }[];
};
export type GlobalBoard = {
  leaderboard: (Pick<FanProfile, "id" | "name" | "medals"> & { rank: number })[];
  nextOffset: number | null;
};
export type Message = {
  userId: string;
  matchId: string;
  cycle: number;
  name: string;
  text: string;
  createdAt: string;
  id: string;
};
