/** Source of truth for the currently approved TDSW R1 quoting catalogue. */
export const TDSW_R1_WORKBOOKS = [
  "1- Van vach trong_R1.xlsx",
  "2- Van san trong nha_R1.xlsx",
  "3- Van vach ngoai_R1.xlsx",
  "4- Decking_R1.xlsx",
] as const;

/** Workbooks whose configured profiles may be offered to Sales at runtime. */
export const TDSW_RUNTIME_WORKBOOKS = [
  ...TDSW_R1_WORKBOOKS,
  "GLT.xlsx",
  "CLT - Go Spruce.xlsx",
] as const;

export const TDSW_R1_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  INDOOR_FLOORING: "Ván sàn trong nhà",
  INDOOR_WALL_CEILING: "Vách / trần trong nhà",
  OUTDOOR_WALL: "Vách / trần ngoài nhà Thermo",
  OUTDOOR_DECKING: "Decking ngoài trời",
};

export const TDSW_RUNTIME_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  ...TDSW_R1_CATEGORY_LABELS,
  GLT: "Dầm gỗ ghép GLT",
  CLT: "Tấm gỗ khối CLT",
};
