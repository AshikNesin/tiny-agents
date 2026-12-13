export type { Browser, BrowserLive, BrowserTab } from "./browser";
export {
  connectBrowser,
  createCdpTransport,
  openLocalBrowser,
  type BrowserViewport,
  type CdpTransportOptions,
  type ConnectBrowserOptions,
  type OpenLocalBrowserOptions,
} from "./open";
export { createChromiumTransport, pageSession, type ChromiumTransportOptions } from "./local";
export type {
  BrowserPhase,
  BrowserSession,
  BrowserTransport,
  BrowserVnc,
  OpenBrowserOptions,
} from "./session";
export {
  FrameOriginError,
  OriginMismatchError,
  type SecretCapture,
  type SecretFill,
  type SecretFillField,
} from "./fill";
export { SecretValue, VaultTargetMovedError } from "./secret";
export { assertRefShape, checkNavigableUrl, isBlockedPrivateUrl, parseExemptHosts } from "./guard";
export { checkPublicUrl, isPrivateAddress } from "./public-url";
export { filterSnapshot, pageWindow, snapshotDiff } from "./snapshot";
export type { ResolveHost } from "./navigation-guard";
export type { LocatorAction, LocatorTarget } from "./locate";
