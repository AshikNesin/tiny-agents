import { Fragment } from "react";
import { Link } from "react-router-dom";
import { settingsSectionsFor } from "../pages/settings/sections";

const PREFIX = "Settings → ";

export function SettingsLinkedText({ text }: { text: string }) {
  const sections = [...settingsSectionsFor(false)].sort((a, b) => b.label.length - a.label.length);
  const parts: Array<string | { label: string; to: string }> = [];
  let at = 0;
  for (let index = text.indexOf(PREFIX); index !== -1; index = text.indexOf(PREFIX, index + 1)) {
    const rest = text.slice(index + PREFIX.length);
    const section = sections.find(
      (s) => rest.startsWith(s.label) && !/[A-Za-z0-9]/.test(rest.charAt(s.label.length)),
    );
    if (!section) continue;
    const label = PREFIX + section.label;
    parts.push(text.slice(at, index), { label, to: `/settings/${section.id}` });
    at = index + label.length;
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
