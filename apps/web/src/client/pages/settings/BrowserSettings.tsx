import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import type { BrowserPlaceView } from "../../../shared/api/options";
import { useFeatures, useOptions } from "../../queries/options";
import { FeatureRow } from "./FeatureRow";
import { OptionFields, PlaceOptionFields } from "../../components/OptionFields";
import { CopiedLogins, OwnChromeSettings } from "../../../core-plugins/own-chrome/web/public";
import { PlacePicker } from "./PlacePicker";
import { SETTINGS_ROW, SETTINGS_ROWS, SettingsGroup } from "../../components/SettingsRows";

const OWN_CHROME = "own-chrome";

export function BrowserSettings() {
  const features = useFeatures();
  const options = useOptions();
  if (features.status === "failed") {
    return <p className="text-muted-foreground text-sm">{features.loadError}</p>;
  }
  if (features.status === "loading" || options.status === "loading") {
    return <SkeletonList label="Loading browser settings" rows={3} leading="none" secondaryLine />;
  }
  const { features: on, switches, botBrowserPlaces } = features.data;
  const browser = switches.find((feature) => feature.name === "browser");
  const ownChrome = botBrowserPlaces.some((place) => place.id === OWN_CHROME);
  return (
    <div className="space-y-8">
      {browser && (
        <div className={SETTINGS_ROWS}>
          <FeatureRow feature={browser} on={on.browser} />
          {!on.browser && (
            <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>
              While this is off, bots can&apos;t browse anywhere, your own browser included.
            </p>
          )}
        </div>
      )}
      {on.browser && (
        <SettingsGroup
          title="Shared browser"
          description="One choice for the whole app. Every bot browses here unless you choose another browser in that bot's settings."
        >
          <SharedBrowserPlace />
        </SettingsGroup>
      )}
      {ownChrome && <CopiedLogins />}
      {ownChrome && <OwnChromeSettings />}
      {botBrowserPlaces
        .filter((place) => place.id !== OWN_CHROME)
        .map((place) => (
          <BotPlace key={place.id} place={place} />
        ))}
    </div>
  );
}

function BotPlace({ place }: { place: BrowserPlaceView }) {
  return (
    <SettingsGroup title={place.label} description="Only for the bots you choose.">
      <div className={cn(SETTINGS_ROW, "space-y-1 text-sm")}>
        {place.note && <p>{place.note}</p>}
        <p className="text-muted-foreground">
          In a bot&apos;s settings, set Where it browses to {place.label}.
        </p>
      </div>
    </SettingsGroup>
  );
}

function SharedBrowserPlace() {
  const options = useOptions();
  const features = useFeatures();
  if (options.status === "failed") {
    return <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>{options.loadError}</p>;
  }
  if (options.status !== "ready" || features.status !== "ready") return null;
  const places = features.data.browserPlaces;
  const chosen = options.data.options.find((o) => o.key === "browserProvider")?.value;
  const place = places.find((candidate) => candidate.id === chosen);
  return (
    <div className={cn(SETTINGS_ROW, "space-y-4")}>
      <PlacePicker
        id="browser-place"
        setting="browserProvider"
        what="browser"
        places={places}
        automatic="Automatic"
      />
      {chosen ? (
        <PlaceOptionFields socket="browser" place={chosen} />
      ) : (
        <p className="text-muted-foreground text-sm">
          A CDP URL if one is set, else the sandbox when it is on, else this server.
        </p>
      )}
      {place?.note && <p className="text-muted-foreground text-sm">{place.note}</p>}
      <OptionFields feature="browser" />
    </div>
  );
}
