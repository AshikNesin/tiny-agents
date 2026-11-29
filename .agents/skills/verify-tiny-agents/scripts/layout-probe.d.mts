export declare const VIEWPORTS: Record<
  "phone" | "desktop",
  { viewport: { width: number; height: number }; isMobile?: boolean; hasTouch?: boolean }
>;
export declare const CHECKS: Record<string, string>;
export declare function routePaths(appSource: string): string[];
export declare function sectionIds(sectionsSource: string): string[];
export declare function layoutPages(repo: string, filled?: Record<string, string>): string[];
export declare function probe(): Record<string, string[]>;
