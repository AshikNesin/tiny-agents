import { Fragment } from "react";
import { Link } from "react-router-dom";
import { settingsSectionsFor } from "../pages/settings/sections";

const SETTINGS_PATH = /Settings → ([A-Z][A-Za-z0-9 ]*[A-Za-z0-9])/g;

export function SettingsLinkedText({ text }: { text: string }) {
  const sections = settingsSectionsFor(false);
  const parts: Array<string | { label: string; to: string }> = [];
  let at = 0;
  for (const match of text.matchAll(SETTINGS_PATH)) {
    const section = sections.find((s) => s.label === match[1]);
    if (!section) continue;
    parts.push(text.slice(at, match.index), { label: match[0], to: `/settings/${section.id}` });
    at = match.index + match[0].length;
  }
  parts.push(text.slice(at));
  return (
    <>
      {parts.map((part, index) =>
        typeof part === "string" ? (
          <Fragment key={index}>{part}</Fragment>
        ) : (
          <Link key={index} to={part.to} className="underline underline-offset-4">
            {part.label}
          </Link>
        ),
      )}
    </>
  );
}
