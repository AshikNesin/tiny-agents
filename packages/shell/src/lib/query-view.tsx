import { type ReactElement, type ReactNode, useState } from "react";
import {
  hashKey,
  useQuery,
  type keepPreviousData,
  type QueryFunction,
  type QueryKey,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { ErrorState, RetryButton } from "@groot/ui/empty-state";
import { ApiError } from "./api";
import { describeError } from "./feedback";

const RESULT = Symbol("query result");

export interface PageQuery<T> {
  readonly [RESULT]: { data: T | undefined; error: Error | null };
  readonly refetch: () => Promise<void>;
  readonly dataUpdatedAt: number;
}

type AllowedOption =
  | "queryKey"
  | "queryFn"
  | "select"
  | "staleTime"
  | "gcTime"
  | "retry"
  | "retryDelay"
  | "refetchInterval"
  | "refetchIntervalInBackground"
  | "refetchOnMount"
  | "refetchOnReconnect"
  | "refetchOnWindowFocus"
  | "structuralSharing"
  | "meta";

type PageQueryOptions<TFetched, T, TKey extends QueryKey> = Pick<
  UseQueryOptions<TFetched, Error, T, TKey>,
  Exclude<AllowedOption, "queryFn">
> & {
  queryFn: QueryFunction<TFetched, TKey>;
  placeholderData?: typeof keepPreviousData;
} & {
  [K in Exclude<keyof UseQueryOptions, AllowedOption | "placeholderData">]?: never;
};

export function usePageQuery<TFetched, T = TFetched, TKey extends QueryKey = QueryKey>(
  options: PageQueryOptions<TFetched, T, TKey>,
): PageQuery<T> {
  const result = useQuery<TFetched, Error, T, TKey>({
    ...options,
    networkMode: "always",
    enabled: true,
    subscribed: true,
  });

  const key = hashKey(options.queryKey);
  const [failed, setFailed] = useState<{ key: string; error: Error } | null>(null);
  const loaded = result.data !== undefined && !result.isPlaceholderData;
  if (loaded && failed) setFailed(null);
  if (!loaded && result.error && result.error !== failed?.error) {
    setFailed({ key, error: result.error });
  }
  const error = result.error ?? (!loaded && failed?.key === key ? failed.error : null);

  return {
    [RESULT]: { data: error && !loaded ? undefined : result.data, error },
    refetch: async () => {
      await result.refetch();
    },
    get dataUpdatedAt() {
      return result.dataUpdatedAt;
    },
  };
}

export function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.fromServer && [403, 404, 410].includes(error.status);
}

export interface QueryFailure {
  title: string;
  message: string;
  gone: boolean;
  retry: () => Promise<void>;
}

function FailureLine({
  title,
  message,
  retry,
}: {
  title: string;
  message: string;
  retry: () => Promise<void>;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs text-destructive"
    >
      <p>
        {title}. {message}
      </p>
      <RetryButton size="xs" onRetry={retry} />
    </div>
  );
}

type DataOf<Q> = Q extends PageQuery<infer T> ? T : never;

type QueryViewProps<Q extends PageQuery<any>> = {
  query: Q;
  subject: string;
  loading: ReactElement;
  error?: (failure: QueryFailure) => ReactElement;
  compact?: boolean;
  neverStale?: boolean;
  children: (data: DataOf<Q>) => ReactNode;
} & EmptyProps<DataOf<Q>>;

type EmptyProps<T> = [Extract<T, readonly unknown[]>] extends [never]
  ? { empty?: never }
  : {
      empty: ReactElement | null;
    };

export function QueryView<Q extends PageQuery<any>>(props: QueryViewProps<Q>) {
  const { query, subject, loading, error: drawFailure, compact, neverStale, children } = props;
  const { data: loaded, error } = query[RESULT] as { data?: DataOf<Q>; error: Error | null };
  const gone = isGone(error);
  const data = error && (gone || neverStale) ? undefined : loaded;
  const retry = query.refetch;
  const message = describeError(error, "Please try again.");

  const view = () => {
    if (data !== undefined) {
      const isEmptyList = Array.isArray(data) && data.length === 0;
      return isEmptyList && props.empty !== undefined ? props.empty : children(data);
    }
    if (!error) return loading;
    const title = `Couldn’t load ${subject}`;
    if (drawFailure) return drawFailure({ title, message, gone, retry });
    if (compact) return <FailureLine title={title} message={message} retry={retry} />;
    return <ErrorState title={title} description={message} onRetry={retry} />;
  };

  return (
    <>
      {data !== undefined && error && (
        <FailureLine title={`Couldn’t refresh ${subject}`} message={message} retry={retry} />
      )}
      {view()}
    </>
  );
}
