import type { ReactNode } from "react";

/**
 * Formats a stored lead value for display in a table cell.
 *
 * React renders nothing for booleans and concatenates arrays, so booleans
 * are shown as "true"/"false" and lists are joined with ", ".
 *
 * @param value - The stored lead value.
 * @returns The value ready to render.
 */
export const formatLeadValue = (value: unknown): ReactNode => {
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.join(", ");
  return value as ReactNode;
};
