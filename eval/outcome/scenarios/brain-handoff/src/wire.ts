import type { User } from "./api";

export const toWire = (user: User) => ({ id: user.id, fullName: user.fullName, email: user.email });
