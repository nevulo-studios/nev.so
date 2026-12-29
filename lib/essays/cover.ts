/**
 * The cloths an essay can be bound in. nevadmin offers the same keys
 * (src/lib/essay-cover.ts there), so add a colour in both places.
 */
export const CLOTHS = {
  plum: { cloth: "#4a2145", thread: "#5e3058", ribbon: "#f5a3c7" },
  rose: { cloth: "#c2577f", thread: "#cf6e92", ribbon: "#4a2145" },
  lilac: { cloth: "#8271b8", thread: "#9384c4", ribbon: "#f3cf9b" },
  ink: { cloth: "#26222f", thread: "#35303f", ribbon: "#c2577f" },
  moss: { cloth: "#4c5a41", thread: "#5c6b50", ribbon: "#f3cf9b" },
  clay: { cloth: "#a8553a", thread: "#b8674c", ribbon: "#f6e9dc" },
  bone: { cloth: "#d8cbb8", thread: "#cbbca6", ribbon: "#a8553a" },
} as const;

export type ClothName = keyof typeof CLOTHS;
export type CoverStyle = "cloth" | "art";

export function clothFor(name: string | null | undefined) {
  return CLOTHS[(name ?? "") as ClothName] ?? CLOTHS.plum;
}
