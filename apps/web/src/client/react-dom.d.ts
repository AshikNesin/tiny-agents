import type { HTMLAttributes } from "react";

declare module "react" {
  interface IframeHTMLAttributes<T> extends HTMLAttributes<T> {
    csp?: string | undefined;
  }
}
