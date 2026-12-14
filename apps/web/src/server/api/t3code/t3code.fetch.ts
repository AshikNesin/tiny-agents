import { app } from "../../app-root";
import { mcpFetch } from "../connections/mcp-fetch";

const owned = mcpFetch({ allowPrivateNetwork: true, secretHeader: null });

export const t3codeFetch: typeof fetch = (input, init) =>
  (app().t3code.fetch ?? owned)(input instanceof Request ? input.url : input, init);
