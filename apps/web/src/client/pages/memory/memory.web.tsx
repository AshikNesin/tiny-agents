import { lazy } from "react";
import { Brain } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { LibraryNav, Pages } from "../../lib/web-slots";

const MemoryPage = lazy(() => import("./index").then((module) => ({ default: module.MemoryPage })));

export const memoryWeb = defineWebPlugin({
  id: "memory",
  give: [
    LibraryNav.give({ label: "Memory", icon: Brain, to: "/memory" }),
    Pages.give({ paths: ["/memory"], page: MemoryPage }),
  ],
});
