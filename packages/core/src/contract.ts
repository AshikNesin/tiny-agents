import type { ZodType, z } from "zod";

export interface Json<S extends ZodType = ZodType> {
  kind: "json";
  schema: S;
  status: 200 | 201;
}

export interface Empty {
  kind: "empty";
}

export interface Bytes {
  kind: "bytes";
}

export function json<S extends ZodType>(schema: S, status: Json["status"] = 200): Json<S> {
  return { kind: "json", schema, status };
}
export const empty: Empty = { kind: "empty" };
export const bytes: Bytes = { kind: "bytes" };

type Fields = ZodType & { _zod: { input: Record<string, unknown> } };

interface Read {
  route: `GET /${string}`;
  query?: Fields;
  body?: never;
  form?: never;
  returns: Json | Bytes;
}

interface Write {
  route: `${"POST" | "PUT" | "PATCH" | "DELETE"} /${string}`;
  query?: Fields;
  returns: Json | Empty;
}

export type Endpoint =
  | Read
  | (Write & { body?: ZodType; form?: never })
  | (Write & { body?: never; form: Fields });
export type Endpoints = Record<string, Endpoint>;

export interface Contract<E extends Endpoints = Endpoints> {
  base: `/${string}`;
  endpoints: E;
}

export function defineContract<const B extends `/${string}`, const E extends Endpoints>(
  base: B & CheckedBase<B>,
  endpoints: E & { [K in keyof E]: Checked<E[K]> },
): Contract<E> {
  return { base, endpoints };
}

type ParamName<Segment> = Segment extends `:${infer Name}{${string}`
  ? Name
  : Segment extends `:${infer Name}`
    ? Name
    : never;
type Segments<Path> = Path extends `${infer Segment}/${infer Rest}`
  ? Segment | Segments<Rest>
  : Path;
type ParamsOf<Route> = Route extends `${string} ${infer Path}` ? ParamName<Segments<Path>> : never;

export type Params<E extends Endpoint, Value> = [ParamsOf<E["route"]>] extends [never]
  ? unknown
  : { params: Record<ParamsOf<E["route"]>, Value> };

type RequestPart = "query" | "body" | "form";
export type Sent<E> = { [K in keyof E & RequestPart]: z.input<E[K]> };
export type Parsed<E> = { [K in keyof E & RequestPart]: z.output<E[K]> };

export type Sendable<T> = T extends string
  ? string extends T
    ? T | Date
    : T
  : T extends object
    ? { [K in keyof T]: Sendable<T[K]> }
    : T;

interface Refused<Message> {
  error: Message;
}
type Must<T, Safe, Message> = [T] extends [Safe] ? unknown : Refused<Message>;

type JsonSafe<T, Unknown = never> = unknown extends T
  ? 0 extends 1 & T
    ? never
    : Unknown
  : [z.JSONType] extends [T]
    ? T
    : T extends string | number | boolean | null | undefined
      ? T
      : T extends bigint | symbol | ((...args: never) => unknown)
        ? never
        : { [K in keyof T]: JsonSafe<T[K], Unknown> };

type AnswerSafe<T> = JsonSafe<T, unknown> & NonNullable<unknown>;

type TextSafe<T> = unknown extends T
  ? never
  : [Extract<T, number>] extends [never]
    ? string | undefined
    : string extends T
      ? string | number | undefined
      : never;
type QuerySafe<T> = unknown extends T ? never : { [K in keyof T]: TextSafe<T[K]> };

type List<T> = Extract<T, readonly unknown[]>;
type FormValueSafe<T> = unknown extends T
  ? never
  : [List<T>[number]] extends [Exclude<T, List<T>>]
    ? List<T> | Blob | TextSafe<Exclude<T, List<T> | Blob>>
    : never;
type FormSafe<T> = unknown extends T ? never : { [K in keyof T]: FormValueSafe<T[K]> };

type IsWide<T extends string> = NonNullable<unknown> extends Record<T, 1> ? true : false;

type CheckedBase<B extends string> =
  IsWide<B> extends true
    ? Refused<"Write the base in the call: a type annotation hides it from these checks.">
    : B extends `${string}${":" | "*"}${string}` | `${string}/`
      ? Refused<"The base is fixed text such as /todos. Put a :param in each endpoint's route.">
      : unknown;

type CheckedRoute<Route extends string> =
  IsWide<Route> extends true
    ? Refused<"Write the endpoints in the call: a type annotation hides them from these checks.">
    : [CheckedSegment<Segments<Route>>] extends [never]
      ? unknown
      : Refused<CheckedSegment<Segments<Route>>>;

type CheckedSegment<Segment> = Segment extends `*${string}`
  ? "A client cannot call a wildcard. Name the part: /files/:path{.+}"
  : Segment extends `:${string}?`
    ? "Declare a route with the param and one without it, not an optional param."
    : Segment extends `:${string}{${string}}`
      ? never
      : Segment extends `${string}${"{" | "}"}${string}`
        ? "A pattern ends its segment and has no slash, which the client sends as %2F: /:path{.+}"
        : never;

type Checked<E> = (E extends { route: infer Route extends string }
  ? { route: CheckedRoute<Route> }
  : unknown) &
  (E extends { query: infer S extends ZodType }
    ? {
        query: Must<
          z.input<S>,
          QuerySafe<z.input<S>>,
          "A query is text: z.coerce.number<number | string>() for a number, z.stringbool() for a boolean, .optional() rather than .nullable()"
        >;
      }
    : unknown) &
  (E extends { form: infer S extends ZodType }
    ? {
        form: Must<
          z.input<S>,
          FormSafe<z.input<S>>,
          "A form is files and text: z.coerce.number<number | string>() for a number, z.stringbool() for a boolean, z.preprocess((v: File | File[]) => [v].flat(), z.array(z.instanceof(File))) for files"
        >;
      }
    : unknown) &
  (E extends { body: infer S extends ZodType }
    ? {
        body: Must<
          z.input<S>,
          JsonSafe<z.input<S>>,
          "The caller sends JSON: z.iso.datetime() for a date, z.json() for any value, z.coerce.number<number>() rather than z.coerce.number()"
        >;
      }
    : unknown) &
  (E extends { returns: Json<infer S> }
    ? {
        returns: Must<
          [z.output<S>, z.input<S>],
          [AnswerSafe<z.output<S>>, AnswerSafe<z.input<S>>],
          "The response is JSON: z.string() for a date, z.unknown() for any value, and never null as a whole"
        >;
      }
    : unknown);
