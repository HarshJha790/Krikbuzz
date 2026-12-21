import { z } from "zod";
export const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z
    .string()
    .min(8)
    .refine((p) => new TextEncoder().encode(p).length <= 72),
});
export const signup = credentials.extend({ name: z.string().trim().min(1).max(32) });
export type User = { id: string; name: string; email: string; role: "fan" | "admin" };
export type Session = { user: User; token: string };
export const buckets = ["0-5", "6-10", "11+"] as const;
export const prediction = z.object({
  innings: z.int().min(1).max(2),
  over: z.int().min(1).max(20),
  bucket: z.enum(buckets),
});
export type Prediction = z.infer<typeof prediction>;
