import { useEffect, useState } from "react";

const FACE = "https://api.dicebear.com/10.x/gaze/svg";
const EYE = "#0f172a";
const PLAIN_ACCENT = "var(--info)";

export function faceUrl(name: string, asleep: boolean): string {
  const url = `${FACE}?seed=${encodeURIComponent(name)}`;
  return asleep ? `${url}&eyesVariant=squint` : url;
}

export function accentOf(svg: string): string {
  const fills = [...svg.matchAll(/fill="(#[0-9a-f]{6})"/gi)].map((match) => match[1]!);
  return fills.find((fill) => fill.toLowerCase() !== EYE) ?? PLAIN_ACCENT;
}

function keepPlainAccent(): void {}

export function useFaceAccent(name: string): string {
  const [found, setFound] = useState<{ name: string; accent: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(faceUrl(name, false), { signal: controller.signal })
      .then((response) => (response.ok ? response.text() : ""))
      .then((svg) => setFound({ name, accent: accentOf(svg) }))
      .catch(keepPlainAccent);
    return () => controller.abort();
  }, [name]);
  return found?.name === name ? found.accent : PLAIN_ACCENT;
}
