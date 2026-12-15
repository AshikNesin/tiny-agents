import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

export const NEW_PARAM = "new";

export function useOpenNewFromUrl(open: () => void): void {
  const [params, setParams] = useSearchParams();
  const asked = params.has(NEW_PARAM);
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    if (!asked) return;
    latest.current();
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(NEW_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [asked, setParams]);
}
