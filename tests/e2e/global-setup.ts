import { chromium, type FullConfig } from "@playwright/test";
import { eq } from "drizzle-orm";
import { bootstrap } from "@groot/core/bootstrap";
import { db, users } from "@groot/core/database";
import { hashPassword } from "@groot/core/utils/password.utils";
import { asCoreDatabase } from "../../apps/web/src/server/db";
import { openAppDatabase } from "../../apps/web/src/server/db/legacy-copy";
import { chromiumPath } from "./helpers/chromium";
import { login } from "./helpers/login";

const SEED_USER = {
  email: "demo@example.com",
  password: "demo@example.com",
  name: "Demo User",
};

const WARM_UP_ROUTES = [
  "/tasks",
  "/tasks?tab=scheduled",
  "/chats",
  "/routines",
  "/jobs",
  "/skills",
  "/storage",
  "/vault",
  "/terminal",
  "/settings/server",
  "/settings/account",
  "/plugins",
];

async function warmUpDevServer(config: FullConfig): Promise<string> {
  const { baseURL, launchOptions } = config.projects[0]!.use;
  const browser = await chromium.launch({
    executablePath: launchOptions?.executablePath ?? chromiumPath(),
  });
  try {
    const page = await browser.newPage({ baseURL });
    await login(page);
    for (const route of WARM_UP_ROUTES) {
      await page.goto(route, { waitUntil: "load", timeout: 15_000 }).catch(() => {});
    }
    return `E2E warm-up: signed in and visited ${WARM_UP_ROUTES.length} routes`;
  } finally {
    await browser.close();
  }
}

async function globalSetup(config: FullConfig) {
  bootstrap({
    env: process.env,
    config: { jobs: { enabled: false }, logging: { level: "warn" } },
    db: (env) =>
      asCoreDatabase(openAppDatabase(env.DATABASE_URL, { migrationsFolder: "apps/web/drizzle" })),
  });
  const [existing] = await db.select().from(users).where(eq(users.email, SEED_USER.email)).limit(1);
  if (!existing) {
    await db.insert(users).values({
      email: SEED_USER.email,
      name: SEED_USER.name,
      password: await hashPassword(SEED_USER.password),
    });
  }
  console.log("E2E seed: test user ready");
  console.log(await warmUpDevServer(config).catch((error) => `E2E warm-up skipped: ${error}`));
}

export default globalSetup;
