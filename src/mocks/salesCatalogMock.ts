export type SalesCatalogCategory = "INTERIOR" | "OUTDOOR";

export type SalesCatalogMockItem = {
  salesSku: string;
  productName: string;
  category: SalesCatalogCategory;
  defaultThicknessMm: number;
  defaultWidthMm: number;
  defaultLengthMm: number;
  baselinePriceVndPerSqm: number;
  supportedUnitsJson: string;
};

const supportedUnitsJson = '["m2", "m3", "m_dai", "thanh"]';

export const salesCatalogMock2026: SalesCatalogMockItem[] = [
  {
    salesSku: "INT_01",
    productName: "Van vach/tran",
    category: "INTERIOR",
    defaultThicknessMm: 9,
    defaultWidthMm: 92,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 1_450_000,
    supportedUnitsJson,
  },
  {
    salesSku: "INT_02.3",
    productName: "Van vach/tran phu veneer",
    category: "INTERIOR",
    defaultThicknessMm: 9,
    defaultWidthMm: 115,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 1_650_000,
    supportedUnitsJson,
  },
  {
    salesSku: "INT_03.2",
    productName: "Van vach/tran phu veneer",
    category: "INTERIOR",
    defaultThicknessMm: 9,
    defaultWidthMm: 195,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 1_720_000,
    supportedUnitsJson,
  },
  {
    salesSku: "INT_04.2",
    productName: "Van san ky thuat 02 lop",
    category: "INTERIOR",
    defaultThicknessMm: 18,
    defaultWidthMm: 145,
    defaultLengthMm: 1200,
    baselinePriceVndPerSqm: 1_340_000,
    supportedUnitsJson,
  },
  {
    salesSku: "INT_05.2",
    productName: "Van san ky thuat 02 lop",
    category: "INTERIOR",
    defaultThicknessMm: 15,
    defaultWidthMm: 145,
    defaultLengthMm: 1200,
    baselinePriceVndPerSqm: 1_280_000,
    supportedUnitsJson,
  },
  {
    salesSku: "INT_06.3",
    productName: "Van san Thermo",
    category: "INTERIOR",
    defaultThicknessMm: 15,
    defaultWidthMm: 145,
    defaultLengthMm: 1500,
    baselinePriceVndPerSqm: 1_520_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_01.1",
    productName: "Van tran ngoai troi",
    category: "OUTDOOR",
    defaultThicknessMm: 9,
    defaultWidthMm: 92,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 1_780_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_05.1",
    productName: "Van vach Thermo D",
    category: "OUTDOOR",
    defaultThicknessMm: 14,
    defaultWidthMm: 140,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 2_050_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_09.1",
    productName: "San Decking",
    category: "OUTDOOR",
    defaultThicknessMm: 21,
    defaultWidthMm: 100,
    defaultLengthMm: 3000,
    baselinePriceVndPerSqm: 2_180_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_11",
    productName: "Gach go Ash",
    category: "OUTDOOR",
    defaultThicknessMm: 25,
    defaultWidthMm: 500,
    defaultLengthMm: 500,
    baselinePriceVndPerSqm: 2_350_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_12",
    productName: "Gach go Iroko",
    category: "OUTDOOR",
    defaultThicknessMm: 25,
    defaultWidthMm: 500,
    defaultLengthMm: 500,
    baselinePriceVndPerSqm: 2_480_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_13",
    productName: "Gach go Thong",
    category: "OUTDOOR",
    defaultThicknessMm: 40,
    defaultWidthMm: 500,
    defaultLengthMm: 500,
    baselinePriceVndPerSqm: 2_620_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_14",
    productName: "Gach go Cao su",
    category: "OUTDOOR",
    defaultThicknessMm: 28,
    defaultWidthMm: 300,
    defaultLengthMm: 300,
    baselinePriceVndPerSqm: 2_150_000,
    supportedUnitsJson,
  },
  {
    salesSku: "OUT_15",
    productName: "Gach go Tram",
    category: "OUTDOOR",
    defaultThicknessMm: 28,
    defaultWidthMm: 300,
    defaultLengthMm: 300,
    baselinePriceVndPerSqm: 2_080_000,
    supportedUnitsJson,
  },
];

export default salesCatalogMock2026;
