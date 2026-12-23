import { distinctGifts, type AppPlugin } from "../../plugins";
import { BotBrowserPlaces, BrowserPlaces, type AppBrowserPlace } from "./browser-place";

export function browserPlaces(list?: readonly AppPlugin[]): AppBrowserPlace[] {
  return distinctGifts(BrowserPlaces, "browser place", list);
}

export function botBrowserPlaces(list?: readonly AppPlugin[]): AppBrowserPlace[] {
  return distinctGifts(BotBrowserPlaces, "bot browser place", list);
}
