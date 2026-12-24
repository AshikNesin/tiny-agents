import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vite-plus/test";
import { jobRunner } from "@groot/jobs/server";

it("the app registers every job that the source defines", async () => {
  const roots = ["apps/web/src", ...readdirSync("packages").map((name) => `packages/${name}/src`)];
  const files = roots
    .filter((root) => existsSync(root))
    .flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) =>
        path.resolve(root, file),
      ),
    )
    .filter((file) => file.endsWith(".ts") && /\bdefineJob\b/.test(readFileSync(file, "utf8")));

  for (const file of files) await import(file);
  expect(jobRunner.unregistered()).toEqual([]);
});
