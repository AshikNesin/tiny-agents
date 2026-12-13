export const AUTONOMY_LEVELS = ["ask", "look", "prepare"] as const;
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
};
