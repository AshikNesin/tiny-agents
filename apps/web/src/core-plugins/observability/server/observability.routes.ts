import { z } from "zod";
import { parseBody } from "@groot/core/utils/controller.utils";
import { observabilityEndpoints as E, OTLP_PROTOCOLS } from "../../../shared/api/observability";
import { reply, routes } from "../../../server/api/routes";
import { applyLogExport, sendTestLog } from "../../../server/api/observability/log-export";
import {
  draftFrom,
  environmentExport,
  observabilityData,
  planFor,
  saveLogExportSettings,
} from "../../../server/api/observability/observability.settings";

const router = routes();

const bodySchema = z.object({
  enabled: z.boolean(),
  endpoint: z.string().max(2000),
  protocol: z.enum(OTLP_PROTOCOLS),
  serviceName: z.string().max(200),
  headers: z.string().max(10_000).nullable(),
});

router.on(E.get, (c) => reply(c, observabilityData()));

router.on(E.save, "signedIn", async (c) => {
  const body = await parseBody(c, bodySchema);
  saveLogExportSettings(draftFrom(body), body.headers !== null);
  await applyLogExport();
  return reply(c, observabilityData());
});

router.on(E.test, "signedIn", async (c) => {
  const plan = planFor(draftFrom(await parseBody(c, bodySchema)), environmentExport());
  if (!plan) {
    return reply(c, {
      ok: false as const,
      endpoint: null,
      error:
        "Log export is off. Turn it on here, or set OTEL_EXPORTER_OTLP_ENDPOINT on the server.",
    });
  }
  const error = await sendTestLog(plan);
  return reply(
    c,
    error === null
      ? { ok: true as const, source: plan.source, endpoint: plan.url }
      : { ok: false as const, endpoint: plan.url, error },
  );
});

export default router.hono;
