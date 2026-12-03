import { learnOrigin } from "../../env";
import { routes, type Routes } from "../routes";

export function learnOriginOnSetup(auth: Routes["hono"]): Routes["hono"] {
  const router = routes();
  router.use("/setup", async (c, next) => {
    await next();
    if (c.req.method === "POST" && c.res.status === 201)
      learnOrigin({
        origin: c.req.header("origin"),
        hosts: [c.req.header("host"), c.req.header("x-forwarded-host")],
      });
  });
  router.hono.route("/", auth);
  return router.hono;
}
