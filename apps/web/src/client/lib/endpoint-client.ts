import { apiClient } from "@groot/shell/lib/api";
import {
  fillPath,
  type Endpoint,
  type EndpointMethod,
  type Page,
  type PathParams,
} from "../../shared/api/endpoint";

type Input<P extends string, Body, Query> = ([keyof PathParams<P>] extends [never]
  ? { params?: undefined }
  : { params: PathParams<P> }) &
  ([Body] extends [undefined] ? { body?: undefined } : { body: Body }) &
  ([Query] extends [undefined] ? { query?: undefined } : { query?: Query }) & {
    headers?: Readonly<Record<string, string>>;
    keepalive?: boolean;
  };

type Call<E> =
  E extends Endpoint<EndpointMethod, infer P, infer Res, infer Body, infer Query>
    ? [Res] extends [Page]
      ? never
      : {} extends Input<P, Body, Query>
        ? (input?: Input<P, Body, Query>) => Promise<Res>
        : (input: Input<P, Body, Query>) => Promise<Res>
    : never;

type AnyEndpoint = Endpoint<EndpointMethod, string, unknown, unknown, unknown>;

type Sent = {
  params?: Readonly<Record<string, string | number>>;
  body?: unknown;
  query?: object;
  headers?: Readonly<Record<string, string>>;
  keepalive?: boolean;
};

function send<Res>(route: AnyEndpoint, input: Sent = {}): Promise<Res> {
  const url = fillPath(route.path, input.params ?? {});
  const options = {
    params: { ...input.query },
    headers: { ...input.headers },
    ...(input.keepalive ? { keepalive: true } : {}),
  };
  if (route.method === "get") return apiClient.request<Res>("get", url, options);
  return apiClient.request<Res>(route.method, url, {
    ...options,
    body: input.body,
    emptyOk: route.method === "delete",
  });
}

export function client<T extends Record<string, AnyEndpoint>>(
  endpoints: T,
): { [K in keyof T]: Call<T[K]> } {
  const calls: Record<string, (input?: Sent) => Promise<unknown>> = {};
  for (const [name, route] of Object.entries(endpoints)) {
    calls[name] = (input) => send(route, input);
  }
  return calls as { [K in keyof T]: Call<T[K]> };
}

export function pageUrl<P extends string>(
  route: Endpoint<"get", P, Page>,
  ...params: [keyof PathParams<P>] extends [never] ? [] : [PathParams<P>]
): string {
  return apiClient.url(fillPath(route.path, params[0] ?? {}));
}
