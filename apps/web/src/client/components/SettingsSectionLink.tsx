import { Link } from "react-router-dom";
import { Button } from "@groot/ui/button";
import { settingsSectionsFor, type SettingsSectionId } from "../pages/settings/sections";

export function SettingsSectionLink({ section }: { section: SettingsSectionId }) {
  const label = settingsSectionsFor(false).find((candidate) => candidate.id === section)?.label;
  return (
    <Button size="sm" variant="outline" render={<Link to={`/settings/${section}`} />}>
      Open {label} settings
    </Button>
  );
}
