import { withBaseline } from "outtrue";
import recommended from "outtrue/configs/recommended.json" with { type: "json" };
import baseline from "./outtrue-baseline.json" with { type: "json" };

const UI = ["apps/**/*.tsx", "packages/**/*.tsx"];

const VENDORED = ["packages/ui/vendor/**"];

const DESIGN_SYSTEM = "packages/ui/src/**";

const DESIGN_SYSTEM_ONLY_RULES = [
  "outtrue/layout-only-classname",
  "outtrue/no-duplicate-primitives",
  "outtrue/no-rebuilt-primitives",
  "outtrue/one-way-imports",
  "outtrue/wrapped-libraries",
];

export const outtrueSettings = {
  outtrue: {
    primitives: "@groot/ui/",
    alias: { "@groot/ui/": "../../packages/ui/src/" },
  },
};

export function outtrueOverrides() {
  const { overrides } = withBaseline(
    {
      overrides: [
        {
          files: UI,
          excludeFiles: VENDORED,
          jsPlugins: ["outtrue"],
          rules: recommended.rules,
        },
        {
          files: [DESIGN_SYSTEM],
          jsPlugins: ["outtrue"],
          rules: Object.fromEntries(DESIGN_SYSTEM_ONLY_RULES.map((rule) => [rule, "off"])),
        },
      ],
    },
    baseline,
  );
  return overrides;
}
