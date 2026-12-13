export const AUTONOMY_LEVELS = ["ask", "look", "prepare", "act"] as const;
export type Autonomy = (typeof AUTONOMY_LEVELS)[number];

export const DEFAULT_AUTONOMY: Autonomy = "prepare";

export const autonomyLabels: Record<Autonomy, { label: string; hint: string }> = {
  ask: { label: "Only when asked", hint: "It never works without you asking." },
  look: {
    label: "Suggest",
    hint: "It checks in a few times a day and suggests work. You press Start.",
  },
  prepare: {
    label: "Do the safe part",
    hint: "It starts the work it suggests. Tools set to Ask still wait for you.",
  },
  act: {
    label: "Do it, tell me",
    hint: "In its tasks it also runs tools set to Ask without asking, then reports. Tools set to Ask (always) and vault use still wait for you.",
  },
};

export const startsItsWork = (autonomy: Autonomy): boolean =>
  autonomy === "prepare" || autonomy === "act";
