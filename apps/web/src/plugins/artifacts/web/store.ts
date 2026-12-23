import { create } from "zustand";

interface OpenArtifact {
  artifactId: string;
  seq: number;
}

interface ArtifactPanelState {
  open: OpenArtifact | null;
  opener: HTMLElement | null;
  show: (artifact: OpenArtifact, opener?: HTMLElement | null) => void;
  close: () => void;
}

export const useArtifactPanel = create<ArtifactPanelState>((set) => ({
  open: null,
  opener: null,
  show: (artifact, opener) =>
    set((state) => ({ open: artifact, opener: opener === undefined ? state.opener : opener })),
  close: () => set({ open: null }),
}));

export function dismissArtifactPanel(): void {
  const { opener, close } = useArtifactPanel.getState();
  close();
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}
