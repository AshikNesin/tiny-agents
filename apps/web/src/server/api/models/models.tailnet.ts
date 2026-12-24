import { eq, ne } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { findTailnetGateway, type TailnetGateway } from "@groot/ai/node";
import { MODEL_PROVIDERS } from "@tiny-agents/agent";
import { db, kv, providers } from "../../db";
import type { TailnetGatewayData } from "../../../shared/api/models";
import { discoverNew } from "./models.discovery";
import { guardedGet } from "./models.fetch";
import { createAccountSchema } from "./models.schema";
import { createAccount, GATEWAY_DELETED } from "./models.service";

const PROBE_TIMEOUT_MS = 2_000;
const SEARCH_EVERY_MS = 10 * 60_000;

const find = () =>
  findTailnetGateway({
    appName: MODEL_PROVIDERS.appName,
    get: (url, headers) =>
      guardedGet(url, headers, { allowPrivateNetwork: true, timeoutMs: PROBE_TIMEOUT_MS }),
  });

export async function tailnetGateway(): Promise<TailnetGatewayData> {
  return { gateway: (await find()) ?? null };
}

async function wantsGateway(): Promise<boolean> {
  const [accounts, deleted] = await Promise.all([
    db.$count(providers, ne(providers.kind, "faux")),
    db.query.kv.findFirst({ where: eq(kv.key, GATEWAY_DELETED) }),
  ]);
  return accounts === 0 && deleted === undefined;
}

export async function connectTailnetGateway(
  search: () => Promise<TailnetGateway | undefined> = find,
): Promise<boolean> {
  if (!(await wantsGateway())) return false;
  const gateway = await search();
  if (!gateway?.keyless) return false;
  const connection = {
    kind: "tiny-ai-gateway",
    baseUrl: gateway.baseUrl,
    allowPrivateNetwork: true,
  } as const;
  const listed = await discoverNew(connection);
  if (listed.length === 0 || !(await wantsGateway())) return false;
  await createAccount(
    createAccountSchema.parse({ ...connection, name: "tiny-ai-gateway", discovery: "follow" }),
  );
  logger.info({ baseUrl: gateway.baseUrl }, "Models: connected the tailnet's tiny-ai-gateway");
  return true;
}

export function watchTailnetGateway(): () => void {
  let searching = false;
  const search = async () => {
    if (searching) return;
    searching = true;
    try {
      await connectTailnetGateway();
    } catch (error) {
      logger.warn({ error }, "Models: could not connect the tailnet's tiny-ai-gateway");
    } finally {
      searching = false;
    }
  };
  void search();
  const timer = setInterval(() => void search(), SEARCH_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
