import { createMiddleware } from "hono/factory";
import { Boom } from "../errors";
import { env } from "../env";
import { config } from "../config";
import { sha256, timingSafeEqual } from "../utils/encoding.utils";
import { clientIp } from "../utils/controller.utils";
import { rateLimitKey } from "../utils/client-address";
import { rateLimitStoreFor } from "./rate-limit.middleware";
import type { AppEnv } from "../types";

export const adminAuthMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const provided = c.req.header("x-admin-auth-key");
  if (!provided) throw Boom.unauthorized("Admin authentication required");
  const [a, b] = await Promise.all([sha256(provided), sha256(env.ADMIN_AUTH_KEY)]);
  if (timingSafeEqual(a, b)) {
    await next();
    return;
  }
  const { windowMs, max } = config.rateLimits.adminKey;
  const result = await rateLimitStoreFor(c).hit(rateLimitKey(clientIp(c)), {
    name: "admin-key",
    windowMs,
    max,
  });
  if (!result.allowed) {
    throw Boom.tooManyRequests(
      "Too many invalid admin keys from this IP, try again later.",
      null,
      "RATE_LIMIT_EXCEEDED",
    );
  }
  throw Boom.forbidden("Invalid admin auth key");
});
