import type { AnchorHTMLAttributes } from "react";

export function externalLinkProps(
  external?: boolean,
): Pick<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel"> {
  return external ? { target: "_blank", rel: "noopener noreferrer" } : {};
}
