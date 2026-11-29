import { afterEach } from "vite-plus/test";
import { vaultApi } from "@/lib/vault-api";

afterEach(() => {
  vaultApi.forgetStepUp();
});
