export type EndpointMethod = "get" | "post" | "put" | "patch" | "delete";

type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

export type PathParams<P extends string> = { [K in ParamNames<P>]: string | number };

export interface Endpoint<
  M extends EndpointMethod = EndpointMethod,
  P extends string = string,
  Res = unknown,
  Body = undefined,
  Query = undefined,
> {
  readonly method: M;
  readonly path: P;
  readonly wire?: { res: Res; body: Body; query: Query };
}

export interface Page {
  readonly page: true;
}

declare const streamed: unique symbol;

export interface EventStream<Event> {
  readonly [streamed]: Event;
}

export type StreamEvent<E> =
  E extends Endpoint<"get", string, EventStream<infer Event>> ? Event : never;

export function endpoint<Res, Body = undefined, Query = undefined>() {
  return <M extends EndpointMethod, P extends string>(
    method: M,
    path: P,
  ): Endpoint<M, P, Res, Body, Query> => ({ method, path });
}

export function page<P extends string>(path: P): Endpoint<"get", P, Page> {
  return { method: "get", path };
}

export function stream<Event>() {
  return <P extends string>(path: P): Endpoint<"get", P, EventStream<Event>> => ({
    method: "get",
    path,
  });
}

export function fillPath(path: string, params: Readonly<Record<string, string | number>>): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Missing path param ${name} for ${path}`);
    return encodeURIComponent(String(value));
  });
}
