import { vi } from "vite-plus/test";

export interface FakeRfb extends EventTarget {
  url: string;
  viewOnly: boolean;
  resizeSession: boolean;
  focus: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  sendKey: ReturnType<typeof vi.fn>;
  clipboardPasteFrom: ReturnType<typeof vi.fn>;
}

export const novnc = { rfbs: [] as FakeRfb[] };

class FakeRfbClass extends EventTarget {
  static messages = { setDesktopSize: vi.fn() };
  viewOnly = false;
  resizeSession = false;
  focus = vi.fn();
  disconnect = vi.fn();
  sendKey = vi.fn();
  clipboardPasteFrom = vi.fn();
  constructor(
    _host: HTMLElement,
    readonly url: string,
  ) {
    super();
    novnc.rfbs.push(this as unknown as FakeRfb);
  }
}

export const novncModule = { default: FakeRfbClass };
