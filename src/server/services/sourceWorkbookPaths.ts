import path from "node:path";
import { TDSW_3012_WORKBOOKS } from "../../shared/tdswCatalog";

const defaultSourceWorkbooksDirectory = path.resolve(
  process.cwd(),
  "docs",
  "refactor",
  "docs",
);

export function sourceWorkbooksDirectory() {
  const configuredDirectory = process.env.COSTING_WORKBOOKS_DIR?.trim();
  return path.resolve(configuredDirectory || defaultSourceWorkbooksDirectory);
}

export function sourceWorkbookPath(filename: string) {
  const configuredDirectory = process.env.COSTING_WORKBOOKS_DIR?.trim();
  const directory = configuredDirectory
    ? path.resolve(configuredDirectory)
    : (TDSW_3012_WORKBOOKS as readonly string[]).includes(filename)
      ? path.resolve(process.cwd(), "docs", "refactor", "newdocs")
      : sourceWorkbooksDirectory();
  return path.join(directory, filename);
}

export function priceBankSourceWorkbookPath() {
  const configuredPath = process.env.PRICE_BANK_XLSX_PATH?.trim();
  return path.resolve(
    configuredPath || path.join(sourceWorkbooksDirectory(), "Ma vat tu + Don gia.xlsx"),
  );
}
