import { reply, routes } from "../routes";
import { Boom } from "@groot/core/errors";
import type { AppContext } from "@groot/core/types";
import { parseBody, parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import {
  addModelSchema,
  createAccountSchema,
  discoverSchema,
  moveToSchema,
  patchAccountSchema,
  patchModelSchema,
  rolesSchema,
  testSchema,
  updateConnectionSchema,
} from "./models.schema";
import * as service from "./models.service";
import { discover } from "./models.discovery";
import { tailnetGateway } from "./models.tailnet";
import { testModel } from "./models.probe";
import { getRoles, putRoles } from "./models.roles";
import { assertStepUp } from "../vault/vault.stepup";
import { modelEndpoints as E } from "../../../shared/api/models";

const router = routes();

const MAX_BODY = 64 * 1024;
router.use("/models/*", async (c, next) => {
  const length = Number(c.req.header("content-length") ?? 0);
  if (length > MAX_BODY) throw Boom.entityTooLarge("The request is too large.");
  await next();
  c.header("Cache-Control", "no-store");
});

const idParam = (c: AppContext) => parseStringParam(c.req.param("id"), "id");

function ifMatch(c: AppContext): number | undefined {
  const raw = c.req.header("if-match")?.replace(/^W\//, "").replace(/"/g, "");
  if (!raw) return undefined;
  const version = Number(raw);
  if (!Number.isInteger(version)) throw Boom.badRequest("If-Match must be the account's version.");
  return version;
}

router.on(E.accounts, async (c) => reply(c, await service.listAccounts()));

router.on(E.tailnetGateway, async (c) => reply(c, await tailnetGateway()));

router.on(E.discover, "signedIn", async (c) =>
  reply(c, await discover(await parseBody(c, discoverSchema))),
);

router.on(E.create, "signedIn", async (c) =>
  reply(c, await service.createAccount(await parseBody(c, createAccountSchema)), 201),
);

router.on(E.patch, "signedIn", async (c) =>
  reply(
    c,
    await service.patchAccount(idParam(c), await parseBody(c, patchAccountSchema), ifMatch(c)),
  ),
);

router.on(E.updateConnection, "stepUpForSome", async (c) => {
  const id = idParam(c);
  const payload = await parseBody(c, updateConnectionSchema);
  const { apiKey: _apiKey, ...reach } = payload;
  if (Object.values(reach).some((value) => value !== undefined)) assertStepUp(c);
  return reply(c, await service.updateConnection(id, payload));
});

router.on(E.available, async (c) =>
  reply(c, { models: await service.availableModels(idParam(c)) }),
);
router.on(E.refresh, "signedIn", async (c) => reply(c, await service.refreshAccount(idParam(c))));

router.on(E.remove, "signedIn", async (c) =>
  reply(c, await service.deleteAccount(idParam(c), parseQuery(c, moveToSchema).moveTo)),
);

router.on(E.addModel, "signedIn", async (c) =>
  reply(c, await service.addModel(idParam(c), await parseBody(c, addModelSchema)), 201),
);

router.on(E.test, "signedIn", async (c) =>
  reply(c, await testModel(await parseBody(c, testSchema))),
);

router.on(E.roles, async (c) => reply(c, await getRoles()));

router.on(E.setRoles, "signedIn", async (c) =>
  reply(c, await putRoles(await parseBody(c, rolesSchema))),
);

router.on(E.patchModel, "signedIn", async (c) =>
  reply(c, await service.patchModel(idParam(c), await parseBody(c, patchModelSchema))),
);

router.on(E.removeModel, "signedIn", async (c) =>
  reply(c, await service.deleteModel(idParam(c), parseQuery(c, moveToSchema).moveTo)),
);

export default router.hono;
