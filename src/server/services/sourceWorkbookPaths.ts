import path from "node:path";

const defaultSourceWorkbooksDirectory = path.resolve(
  process.cwd(),
  "..",
  "tdh-fast-estimation-local-data",
  "source-workbooks",
);

export function sourceWorkbooksDirectory() {
  const configuredDirectory = process.env.COSTING_WORKBOOKS_DIR?.trim();
  return path.resolve(configuredDirectory || defaultSourceWorkbooksDirectory);
}

export function priceBankSourceWorkbookPath() {
  const configuredPath = process.env.PRICE_BANK_XLSX_PATH?.trim();
  return path.resolve(
    configuredPath || path.join(sourceWorkbooksDirectory(), "Ma vat tu + Don gia.xlsx"),
  );
}
