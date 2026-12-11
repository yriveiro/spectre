import type { User } from "./api";

export const profileName = (user: User): string => user.fullName;
