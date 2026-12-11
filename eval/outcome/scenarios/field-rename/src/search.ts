import type { User } from "./api";

export const matches = (user: User, query: string): boolean =>
  user.fullName.toLowerCase().includes(query.toLowerCase());
