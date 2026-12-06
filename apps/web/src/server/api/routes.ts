import { Hono, type Context } from "hono";
import type { H, MiddlewareHandler } from "hono/types";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppContext, AppEnv } from "@groot/core/types";
import { ok } from "@groot/core/utils/api-response.utils";
import type { Jsonified } from "../../shared/json";
import type { Endpoint, EndpointMethod, EventStream, Page } from "../../shared/api/endpoint";
import { assertStepUp } from "./vault/vault.stepup";

export type RouteAccess = "public" | "signedIn" | "stepUp" | "stepUpForSome";

type WriteMethod = "post" | "put" | "patch" | "delete";

type AccessGuard = MiddlewareHandler<AppEnv> & { access: RouteAccess };

function accessGuard(access: RouteAccess): AccessGuard {
  const guard: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (access === "stepUp") assertStepUp(c);
    await next();
  };
  return Object.assign(guard, { access });
}

export function isAccessGuard(handler: unknown): handler is AccessGuard {
  return typeof handler === "function" && "access" in handler;
}

declare const replied: unique symbol;
declare const streamed: unique symbol;

export interface EndpointReply<Res> extends Response {
  readonly [replied]: Res;
}

export interface StreamReply<Event> extends Response {
  readonly [streamed]: (event: Event) => Event;
}

export function reply<T>(
  c: AppContext,
  data: T,
  status?: ContentfulStatusCode,
): EndpointReply<Jsonified<T>> {
  return ok(c, data, status) as Response as EndpointReply<Jsonified<T>>;
}

type Reply<Res> = [Res] extends [Page]
  ? Response
  : [Res] extends [EventStream<infer Event>]
    ? StreamReply<Event>
    : EndpointReply<Res>;

type AnyEndpoint = Endpoint<EndpointMethod, string, unknown, unknown, unknown>;

type EndpointHandler<E> =
  E extends Endpoint<EndpointMethod, infer P, infer Res, unknown, unknown>
    ? (c: Context<AppEnv, P>) => Reply<Res> | Promise<Reply<Res>>
    : never;

type Middleware = MiddlewareHandler<AppEnv>;

type EndpointArgs<E> =
  E extends Endpoint<"get", string, unknown, unknown, unknown>
    ? [handler: EndpointHandler<E>] | [middleware: Middleware[], handler: EndpointHandler<E>]
    :
        | [access: RouteAccess, handler: EndpointHandler<E>]
        | [access: RouteAccess, middleware: Middleware[], handler: EndpointHandler<E>];

export function routes() {
  const hono = new Hono<AppEnv>();
  const register = hono.on.bind(hono) as (method: string, path: string, ...handlers: H[]) => void;
  const read =
    (method: "get") =>
    <P extends string>(path: P, ...handlers: H<AppEnv, P>[]): void =>
      register(method, path, ...(handlers as H[]));
  const write =
    (method: WriteMethod) =>
    <P extends string>(path: P, access: RouteAccess, ...handlers: H<AppEnv, P>[]): void =>
      register(method, path, accessGuard(access) as H, ...(handlers as H[]));
  const on = <E extends AnyEndpoint>(route: E, ...args: EndpointArgs<E>): void => {
    const parts: unknown[] = args.flat();
    const guard = route.method === "get" ? [] : [accessGuard(parts.shift() as RouteAccess)];
    register(route.method, route.path, ...([...guard, ...parts] as H[]));
  };
  return {
    hono,
    on,
    use: hono.use.bind(hono) as (typeof hono)["use"],
    get: read("get"),
    post: write("post"),
    put: write("put"),
    patch: write("patch"),
    delete: write("delete"),
  };
}

export function kitRoutes(
  kit: Hono<AppEnv>,
  access: Readonly<Record<string, RouteAccess>>,
): Hono<AppEnv> {
  const guarded = new Hono<AppEnv>();
  for (const [route, tier] of Object.entries(access)) {
    const [method, path] = route.split(" ") as [string, string];
    guarded.on(method, path, accessGuard(tier));
  }
  guarded.route("/", kit);
  return guarded;
}
export type Routes = ReturnType<typeof routes>;
