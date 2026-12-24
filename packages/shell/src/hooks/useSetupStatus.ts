import { useEffect, useState } from "react";
import { authContract } from "@groot/core/auth/auth.schema";
import { contractClient } from "@groot/shell/lib/contract-client";

const authApi = contractClient(authContract);

export function useSetupStatus(): boolean | undefined {
  const [needsSetup, setNeedsSetup] = useState<boolean>();

  useEffect(() => {
    let live = true;
    authApi.setupStatus().then(
      (status) => live && setNeedsSetup(status.needsSetup),
      () => live && setNeedsSetup(false),
    );
    return () => {
      live = false;
    };
  }, []);

  return needsSetup;
}
