import { Link } from "react-router-dom";
import { Button } from "@groot/ui";

export function FeaturesSettingsLink() {
  return (
    <Button size="sm" variant="outline" render={<Link to="/settings/features" />}>
      Open Features settings
    </Button>
  );
}
