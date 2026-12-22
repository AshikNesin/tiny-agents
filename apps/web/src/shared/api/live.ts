import { endpoint } from "./endpoint";

type Driver = "agent" | "human";

export type BrowserProfile = "shared" | "own";

export type OpenPhase = "installing" | "starting";

interface OpenFields {
  starting: boolean;
  phase: OpenPhase | null;
  error: string | null;
}

interface ProfileFields {
  profile: string;
  label: string;
  bots: { id: string; name: string }[];
}

export interface PageBrowser extends ProfileFields, OpenFields {
  active: boolean;
  driver: Driver | null;
  mode: "vnc" | "headless" | null;
  takeover: string | null;
}

export interface PageBrowserList {
  liveView: boolean;
  setupHint: string | null;
  browsers: PageBrowser[];
}

export interface Desktop extends ProfileFields, OpenFields {
  active: boolean;
  driver: Driver | null;
  takeover: string | null;
}

export interface DesktopList {
  configured: boolean;
  setupHint: string | null;
  width: number | null;
  height: number | null;
  desktops: Desktop[];
}

export interface DesktopApp {
  id: string;
  name: string;
}

export interface DesktopApps {
  apps: DesktopApp[];
}

export interface BrowserStatus extends OpenFields {
  active: boolean;
  profile: BrowserProfile;
  url: string | null;
  driver: Driver | null;
  mode: "vnc" | "headless" | null;
  scale: number | null;
  takeover: string | null;
  place: { label: string; hint: string | null } | null;
}

export interface ComputerStatus extends OpenFields {
  configured: boolean;
  setupHint: string | null;
  active: boolean;
  profile: BrowserProfile;
  driver: Driver | null;
  width: number | null;
  height: number | null;
  takeover: string | null;
}

export interface VncTicket {
  path: string;
  scale: number;
}

export interface LiveStarting {
  starting: true;
}

export interface DriverBody {
  driver: Driver;
}

export interface ResizeBody {
  width: number;
  height: number;
}

export interface OpenAppBody {
  id: string;
}

export interface LiveReset {
  reset: true;
}

export interface AppOpened {
  opened: string;
}

export const browserBotEndpoints = {
  status: endpoint<BrowserStatus>()("get", "/bots/:id/browser"),
  start: endpoint<LiveStarting>()("post", "/bots/:id/browser/start"),
  vncTicket: endpoint<VncTicket>()("post", "/bots/:id/browser/vnc-ticket"),
  resize: endpoint<ResizeBody, ResizeBody>()("post", "/bots/:id/browser/resize"),
  driver: endpoint<DriverBody, DriverBody>()("post", "/bots/:id/browser/driver"),
  reset: endpoint<LiveReset>()("delete", "/bots/:id/browser/profile"),
};

export const browserPageEndpoints = {
  list: endpoint<PageBrowserList>()("get", "/browser"),
  start: endpoint<LiveStarting>()("post", "/browser/:profile/start"),
  vncTicket: endpoint<VncTicket>()("post", "/browser/:profile/vnc-ticket"),
  resize: endpoint<ResizeBody, ResizeBody>()("post", "/browser/:profile/resize"),
  driver: endpoint<DriverBody, DriverBody>()("post", "/browser/:profile/driver"),
  reset: endpoint<LiveReset>()("delete", "/browser/:profile"),
};

export const computerBotEndpoints = {
  status: endpoint<ComputerStatus>()("get", "/bots/:id/computer"),
  start: endpoint<LiveStarting>()("post", "/bots/:id/computer/start"),
  vncTicket: endpoint<VncTicket>()("post", "/bots/:id/computer/vnc-ticket"),
  driver: endpoint<DriverBody, DriverBody>()("post", "/bots/:id/computer/driver"),
  reset: endpoint<LiveReset>()("delete", "/bots/:id/computer/profile"),
};

export const computerPageEndpoints = {
  list: endpoint<DesktopList>()("get", "/computer"),
  start: endpoint<LiveStarting>()("post", "/computer/:profile/start"),
  vncTicket: endpoint<VncTicket>()("post", "/computer/:profile/vnc-ticket"),
  driver: endpoint<DriverBody, DriverBody>()("post", "/computer/:profile/driver"),
  apps: endpoint<DesktopApps>()("get", "/computer/:profile/apps"),
  openApp: endpoint<AppOpened, OpenAppBody>()("post", "/computer/:profile/apps"),
  reset: endpoint<LiveReset>()("delete", "/computer/:profile"),
};
