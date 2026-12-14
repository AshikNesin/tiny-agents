import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useArtifactPanel } from "../../store/artifacts";

const ARTIFACT_PARAM = "artifact";
const ARTIFACT_VERSION_PARAM = "v";

export const LATEST_VERSION = 0;

const PUSHED = "artifactPanel";

function keyOf(open: { artifactId: string; seq: number } | null): string {
  return open ? `${open.artifactId}@${open.seq}` : "";
}

export function useArtifactUrl() {
  const location = useLocation();
  const navigate = useNavigate();
  const open = useArtifactPanel((s) => s.open);
  const params = new URLSearchParams(location.search);
  const id = params.get(ARTIFACT_PARAM);
  const seq = Number(params.get(ARTIFACT_VERSION_PARAM)) || LATEST_VERSION;
  const urlKey = id ? `${id}@${seq}` : "";
  const panelKey = keyOf(open);
  const seen = useRef<{ url: string; panel: string } | null>(null);

  useEffect(() => {
    const last = seen.current;
    if (last === null || last.url !== urlKey) {
      const panel = useArtifactPanel.getState();
      if (id) panel.show({ artifactId: id, seq });
      else if (panel.open) panel.close();
      seen.current = { url: urlKey, panel: urlKey };
      return;
    }
    if (last.panel === panelKey || panelKey === urlKey) {
      seen.current = { url: urlKey, panel: panelKey };
      return;
    }
    seen.current = { url: panelKey, panel: panelKey };
    const next = new URLSearchParams(location.search);
    const state = location.state as Record<string, unknown> | null;
    if (open) {
      next.set(ARTIFACT_PARAM, open.artifactId);
      next.set(ARTIFACT_VERSION_PARAM, String(open.seq));
      const opening = !id;
      navigate(
        { pathname: location.pathname, search: `?${next.toString()}`, hash: location.hash },
        { replace: !opening, state: opening ? { ...state, [PUSHED]: true } : state },
      );
      return;
    }
    if (state?.[PUSHED]) {
      navigate(-1);
      return;
    }
    next.delete(ARTIFACT_PARAM);
    next.delete(ARTIFACT_VERSION_PARAM);
    const search = next.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "", hash: location.hash },
      { replace: true, state },
    );
  }, [urlKey, panelKey, id, seq, open, location, navigate]);
}
