import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@groot/ui/card";
import type { OptionKey } from "../../shared/api/options";
import { OptionFields } from "./OptionFields";

const GROUPS: Array<{ title: string; description: string; keys: OptionKey[] }> = [
  {
    title: "Web search",
    description: "Bots search and read the web through TinyFish.",
    keys: ["tinyfishApiKey"],
  },
  {
    title: "Browser",
    description: "Changes close open browsers; they start again with the new values.",
    keys: ["browserAllowedPrivateHosts", "browserLocale", "browserTimezone"],
  },
  {
    title: "Sandbox and desktop",
    description: "Desktop changes close open desktops; they start again with the new values.",
    keys: ["sandboxEgressAllowlist", "computerDesktopSize", "computerExtraPackages"],
  },
  { title: "Clock", description: "What bots read as now.", keys: ["timeZone"] },
];

export function ToolSetupSettings() {
  return (
    <div className="space-y-6">
      {GROUPS.map((group) => (
        <Card key={group.title}>
          <CardHeader>
            <CardTitle aria-level={2}>{group.title}</CardTitle>
            <CardDescription>{group.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <OptionFields keys={group.keys} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
