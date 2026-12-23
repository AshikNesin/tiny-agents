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
    hint: "It starts the work it suggests. In its chat and its tasks it reads, and makes changes that are easy to undo (files, drafts, branches) without asking. Anything others see or that is hard to undo waits for you.",
  },
  act: {
    label: "Do it, tell me",
    hint: "In its chat and its tasks it also does what others see or is hard to undo (sending, running commands, posting) without asking, then reports. Deleting, new credentials and vault use still wait for you.",
  },
};

export type TrustCeiling = "prepare" | "commit";

export function trustOf(autonomy: Autonomy): TrustCeiling | undefined {
  if (autonomy === "act") return "commit";
  if (autonomy === "prepare") return "prepare";
  return undefined;
}

export const startsItsWork = (autonomy: Autonomy): boolean =>
  autonomy === "prepare" || autonomy === "act";
