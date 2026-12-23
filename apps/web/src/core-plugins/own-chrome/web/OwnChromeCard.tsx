import { OWN_CHROME_PLACE } from "../contract";
import { useFeatures } from "../../../client/queries/options";
import { CopiedLogins } from "./CopiedLogins";
import { OwnChromeSettings } from "./OwnChromeSettings";

export function OwnChromeCard() {
  const features = useFeatures();
  if (features.status !== "ready") return null;
  if (!features.data.botBrowserPlaces.some((place) => place.id === OWN_CHROME_PLACE)) return null;
  return (
    <div className="space-y-8">
      <CopiedLogins />
      <OwnChromeSettings />
    </div>
  );
}
