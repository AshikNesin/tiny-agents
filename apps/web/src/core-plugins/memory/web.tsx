import { lazy } from "react";
import { Brain } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const MemoryPage = lazy(() =>
  import("./web/Memory").then((module) => ({ default: module.MemoryPage })),
);

export const memoryWeb = defineWebPlugin({
  id: "memory",
  give: [
    Nav.give({ group: "library", label: "Memory", icon: Brain, to: "/memory" }),
    Pages.give({ paths: ["/memory"], page: MemoryPage }),
  ],
});
