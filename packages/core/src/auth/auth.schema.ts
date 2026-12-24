import { z } from "zod";
import { defineContract, json } from "../contract";

const emailField = z.email("Invalid email address");
const passwordField = z.string().min(6, "Password must be at least 6 characters");

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password"),
});

export type LoginDTO = z.infer<typeof loginSchema>;

export const createUserSchema = z.object({
  email: emailField,
  password: passwordField,
  name: z.string().min(1, "Name is required").optional(),
});

export type CreateUserDTO = z.infer<typeof createUserSchema>;

const publicUserSchema = z.object({
  id: z.number(),
  email: z.string(),
  name: z.string().nullable(),
  createdAt: z.string().nullable(),
  isAdmin: z.boolean(),
});

const sessionUserSchema = publicUserSchema.omit({ createdAt: true });
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const signInResponseSchema = z.object({ token: z.string(), user: sessionUserSchema });
export type SignInResponse = z.infer<typeof signInResponseSchema>;

const setupStatusSchema = z.object({ needsSetup: z.boolean() });
export type SetupStatus = z.infer<typeof setupStatusSchema>;

export const authContract = defineContract("/auth", {
  login: { route: "POST /login", body: loginSchema, returns: json(signInResponseSchema) },
  setupStatus: { route: "GET /setup", returns: json(setupStatusSchema) },
  setup: { route: "POST /setup", body: createUserSchema, returns: json(signInResponseSchema, 201) },
  logout: { route: "POST /logout", returns: json(z.object({ status: z.string() })) },
  me: { route: "GET /me", returns: json(publicUserSchema) },
  createUser: {
    route: "POST /users",
    body: createUserSchema,
    returns: json(publicUserSchema, 201),
  },
  users: { route: "GET /users", returns: json(z.array(publicUserSchema)) },
});
