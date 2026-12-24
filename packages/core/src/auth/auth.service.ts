import { and, eq, sql } from "drizzle-orm";
import { db, users, type User } from "../database";
import { config } from "../config";
import { Boom } from "../errors";
import { hashPassword, needsRehash, verifyPassword } from "../utils/password.utils";
import type { CreateUserDTO, LoginDTO } from "./auth.schema";

export type PublicUser = Pick<User, "id" | "email" | "name" | "createdAt"> & { isAdmin: boolean };

export function dummyHash(): string {
  return `pbkdf2-sha256$${config.auth.passwordIterations}$${"A".repeat(22)}$${"A".repeat(43)}`;
}

const publicColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  createdAt: users.createdAt,
  isAdmin: users.isAdmin,
};

export function toPublicUser(user: PublicUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    isAdmin: user.isAdmin,
  };
}

export async function findUserById(id: number): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return user ?? null;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return user ?? null;
}

export async function authenticate(data: LoginDTO): Promise<PublicUser> {
  const user = await findUserByEmail(data.email);
  const isValid = await verifyPassword(data.password, user?.password ?? dummyHash());
  if (!user || !isValid) {
    throw Boom.unauthorized("Invalid email or password");
  }
  if (needsRehash(user.password)) {
    await db
      .update(users)
      .set({ password: await hashPassword(data.password) })
      .where(and(eq(users.id, user.id), eq(users.password, user.password)));
  }
  return toPublicUser(user);
}

export async function createUser(
  data: CreateUserDTO,
  options: { isAdmin?: boolean } = {},
): Promise<PublicUser> {
  const [user] = await db
    .insert(users)
    .values({
      email: data.email,
      password: await hashPassword(data.password),
      name: data.name,
      isAdmin: options.isAdmin ?? false,
    })
    .onConflictDoNothing({ target: users.email })
    .returning(publicColumns);
  if (!user) throw Boom.conflict("User with this email already exists");
  return user;
}

export async function hasAnyUser(): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).limit(1);
  return row !== undefined;
}

export async function setupFirstUser(data: CreateUserDTO): Promise<PublicUser> {
  const closed = () => Boom.forbidden("Setup is already complete. Sign in instead.");
  if (await hasAnyUser()) throw closed();

  const [user] = await db
    .insert(users)
    .values({
      id: sql`(SELECT min(${users.id}) FROM ${users})`,
      email: data.email,
      password: await hashPassword(data.password),
      name: data.name,
      isAdmin: true,
    })
    .onConflictDoNothing()
    .returning(publicColumns);
  if (!user) throw closed();
  return user;
}

export async function getUserById({ userId }: { userId: number }): Promise<PublicUser> {
  const user = await findUserById(userId);
  if (!user) {
    throw Boom.notFound(`User with identifier '${userId}' not found`);
  }
  return toPublicUser(user);
}

export async function getAllUsers(): Promise<PublicUser[]> {
  return db.select(publicColumns).from(users).orderBy(users.id);
}
