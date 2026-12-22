/** Member load distribution choices shared by the Properties panel and dialogs. */
import type { MemberLoadDistribution } from "../core/model/types.ts";

export const MEMBER_LOAD_DISTRIBUTION_OPTIONS: readonly {
  value: MemberLoadDistribution;
  label: string;
}[] = [
  { value: "uniform", label: "Uniform" },
  { value: "triangular-start", label: "Single-side triangular (max at start)" },
  { value: "triangular-end", label: "Reversed single-side triangular (max at end)" },
  { value: "triangular-symmetric", label: "Symmetric triangular (peak at middle)" },
];
