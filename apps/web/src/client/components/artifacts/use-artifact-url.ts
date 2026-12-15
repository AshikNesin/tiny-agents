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
  const synced = useRef<string | null>(null);

  useEffect(() => () => useArtifactPanel.getState().close(), []);

  useEffect(() => {
    const panel = useArtifactPanel.getState();
    if (keyOf(panel.open) !== urlKey) {
      if (id) panel.show({ artifactId: id, seq });
      else panel.close();
    }
    synced.current = urlKey;
  }, [urlKey, id, seq]);

  useEffect(() => {
    if (keyOf(useArtifactPanel.getState().open) !== panelKey) return;
    if (synced.current === panelKey || panelKey === urlKey) {
      synced.current = panelKey;
      return;
    }
    synced.current = panelKey;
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
  }, [panelKey, urlKey, id, open, location, navigate]);
}
