"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TDSW_RUNTIME_CATEGORY_LABELS = exports.TDSW_R1_CATEGORY_LABELS = exports.TDSW_SALES_SELECTABLE_WORKBOOKS = exports.TDSW_RUNTIME_WORKBOOKS = exports.TDSW_LEGACY_WORKBOOKS = exports.TDSW_3012_WORKBOOKS = exports.TDSW_R1_WORKBOOKS = void 0;
/** TDSW workbook catalogue shared with TypeScript/CommonJS consumers. */
/** TDSW R1 sources retained for historical RFQs and profile compatibility. */
exports.TDSW_R1_WORKBOOKS = [
    "1- Van vach trong_R1.xlsx",
    "2- Van san trong nha_R1.xlsx",
    "3- Van vach ngoai_R1.xlsx",
    "4- Decking_R1.xlsx",
];
/** Approved 3012 workbooks used for new Sales quotations. */
exports.TDSW_3012_WORKBOOKS = [
    "1- Van vach trong 1225.xlsx",
    "2- Van san trong nha 1225.xlsx",
    "3- Van vach ngoai 1225.xlsx",
    "4- Decking + Gach go 1225.xlsx",
];
exports.TDSW_LEGACY_WORKBOOKS = [
    "5- 0622 Van vach trong.xlsx",
    "6- 0622 Van vach ngoai Thong Thermo.xlsx",
    "7- 0618 Decking Thong Thermo.xlsx",
    "8- 0622 Decking Ash Thermo.xlsx",
    "9- 0622 Flooring.xlsx",
];
/** Profiles retained for calculations, imports, and compatibility with existing RFQs. */
exports.TDSW_RUNTIME_WORKBOOKS = [
    ...exports.TDSW_3012_WORKBOOKS,
    ...exports.TDSW_R1_WORKBOOKS,
    ...exports.TDSW_LEGACY_WORKBOOKS,
    "GLT.xlsx",
    "CLT - Go Spruce.xlsx",
];
/** Workbooks whose configured profiles may be selected for new sales quotations. */
exports.TDSW_SALES_SELECTABLE_WORKBOOKS = [
    ...exports.TDSW_3012_WORKBOOKS,
    "GLT.xlsx",
    "CLT - Go Spruce.xlsx",
];
exports.TDSW_R1_CATEGORY_LABELS = {
    INDOOR_FLOORING: "Ván sàn trong nhà",
    INDOOR_WALL_CEILING: "Vách / trần trong nhà",
    OUTDOOR_WALL: "Vách / trần ngoài nhà Thermo",
    OUTDOOR_DECKING: "Decking ngoài trời",
};
exports.TDSW_RUNTIME_CATEGORY_LABELS = {
    ...exports.TDSW_R1_CATEGORY_LABELS,
    GLT: "Dầm gỗ ghép GLT",
    CLT: "Tấm gỗ khối CLT",
};
