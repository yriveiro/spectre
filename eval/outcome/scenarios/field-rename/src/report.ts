import type { User } from "./api";

export const reportLine = (user: User): string => `${user.id}: ${user.fullName}`;
