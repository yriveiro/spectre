import type { User } from "./api";

export const toRow = (user: User) => ({ id: user.id, full_name: user.fullName });
