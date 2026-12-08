export {
  openComputer,
  type ClickOptions,
  type Computer,
  type OpenComputerOptions,
  type Region,
  type VncView,
} from "./computer";
export {
  DesktopGoneError,
  WindowMismatchError,
  type ComputerAction,
  type ComputerApp,
  type ComputerDesktop,
  type ComputerTransport,
  type ComputerWindow,
  type KeyModifier,
  type MouseButton,
  type OpenDesktopOptions,
  type Point,
  type ScrollDirection,
  type WindowBinding,
} from "./desktop";
export { createX11ComputerTransport, type X11ComputerTransportOptions } from "./x11";
export { parseDesktopSize, parseExtraPackages } from "./vm-setup";
