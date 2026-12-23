import { LivePage } from "../../../client/components/live/LivePage";
import { browserSurface } from "../../../client/components/live/surfaces";

export function BrowserPage() {
  return <LivePage surface={browserSurface} />;
}
