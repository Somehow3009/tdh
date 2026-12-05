import { inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_BASE_URL, loginViaApi, E2E_PASSWORD } from "../../e2e/support/session";

type Profile = {
  profileCode: string; productCategory: string; structureType: string | null; woodSpecies: string | null; finishType: string | null;
  thicknessMm: number | null; widthMm: number | null; lengthMm: number | null; isConfigured: boolean; status: string;
};
type CreatedRfq = { id: number; rfqCode: string; approvalStatus: string; quoteVersion: string; totalOrderValue?: number; firstItemId?: string };

test.describe.configure({ mode: "serial" });

async function signIn(page: Page, username: string, destination: string) {
  await page.goto("/login");
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(E2E_PASSWORD);
  const responsePromise = page.waitForResponse((response) => response.url().includes("/api/v1/auth/login"), { timeout: 30_000 });
  await page.getByRole("button", { name: /Đăng nhập/ }).click();
  const response = await responsePromise;
  expect(response.ok(), `${username} login returned ${response.status()}`).toBeTruthy();
  await page.waitForURL((url) => url.pathname === destination, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.locator("main h1").first()).toBeVisible();
}

async function getConfiguredFlooringProfile(request: APIRequestContext, salesToken: string, finishingOption?: "FINISHED" | "UNFINISHED") {
  const response = await request.get(`${API_BASE_URL}/api/v1/quotations/product-profiles?category=INDOOR_FLOORING`, {
    headers: { Authorization: `Bearer ${salesToken}` },
  });
  expect(response.ok(), `Configured profile query returned ${response.status()}`).toBeTruthy();
  const payload = await response.json() as { profiles: Profile[] };
  const hasExplicitFinishSheets = payload.profiles.some((item) => item.finishType === "NONE" || item.finishType === "FINISHED");
  const supportsRequestedFinish = (item: Profile) => !finishingOption
    || (hasExplicitFinishSheets ? item.finishType === (finishingOption === "UNFINISHED" ? "NONE" : "FINISHED")
      : finishingOption === "FINISHED" && item.finishType === null);
  const profile = payload.profiles.find((item) => item.isConfigured && item.status === "ACTIVE" && supportsRequestedFinish(item)
    && item.woodSpecies && item.thicknessMm && item.widthMm && item.lengthMm);
  expect(profile, "The isolated DB must contain a configured indoor-flooring profile with dimensions and BOM selectors").toBeTruthy();
  return profile!;
}

async function createSingleRfq(request: APIRequestContext, multiplier = 1): Promise<{ salesToken: string; profileCode: string; quote: CreatedRfq }> {
  const sales = await loginViaApi(request, "sales_staff");
  const profile = await getConfiguredFlooringProfile(request, sales.token);
  const structureType = profile.structureType ?? (profile.thicknessMm === 18 ? "3_LAYER" : "2_LAYER");
  const response = await request.post(`${API_BASE_URL}/api/v1/quotations/create`, {
    headers: { Authorization: `Bearer ${sales.token}` },
    data: {
      customerName: `QA isolated ${Date.now()} ${Math.random().toString(16).slice(2, 6)}`,
      projectName: "Lifecycle E2E",
      customerType: "COMPANY",
      productProfileCode: profile.profileCode,
      customSpec: true,
      productCategory: profile.productCategory,
      structureType,
      woodSpecies: profile.woodSpecies,
      finishType: profile.finishType ?? "FINISHED",
      thicknessMm: profile.thicknessMm,
      widthMm: profile.widthMm,
      lengthMm: profile.lengthMm,
      areaSqm: 1,
      quantity: 1,
      salesMultiplier: multiplier,
      useMasterOverrides: true,
    },
  });
  expect(response.status(), `RFQ creation returned ${response.status()}: ${await response.text()}`).toBe(201);
  const quote = await response.json() as CreatedRfq;
  expect(quote.id).toBeGreaterThan(0);
  expect(quote.rfqCode).toMatch(/^TDSW-/);
  return { salesToken: sales.token, profileCode: profile.profileCode, quote };
}

async function createMultiItemRfq(request: APIRequestContext, includeSecondItem = false) {
  const sales = await loginViaApi(request, "sales_staff");
  const profile = await getConfiguredFlooringProfile(request, sales.token, "FINISHED");
  const response = await request.post(`${API_BASE_URL}/api/v1/quotations/create`, {
    headers: { Authorization: `Bearer ${sales.token}` },
    data: {
      customerName: `QA multi-item ${Date.now()}`,
      projectName: "Pricing SKU lifecycle E2E",
      customerType: "COMPANY",
      vatRate: 0.08,
      useMasterOverrides: true,
      items: [
        { id: "qa-item-1", profileCode: profile.profileCode, quantity: 2, multiplier: 1, finishingOption: "FINISHED" },
        ...(includeSecondItem ? [{ id: "qa-item-2", profileCode: profile.profileCode, quantity: 3, multiplier: 1, finishingOption: "FINISHED" }] : []),
      ],
    },
  });
  expect(response.status(), `Multi-item RFQ creation returned ${response.status()}: ${await response.text()}`).toBe(201);
  const quote = await response.json() as CreatedRfq;
  expect(quote.id).toBeGreaterThan(0);
  return { salesToken: sales.token, profileCode: profile.profileCode, quote: { ...quote, firstItemId: quote.firstItemId ?? "qa-item-1" } };
}

async function exportWorkbook(request: APIRequestContext, token: string, rfqId: number, expectedDraft: boolean) {
  const response = await request.get(`${API_BASE_URL}/api/v1/quotations/${rfqId}/export-xlsx`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), `Customer Excel export returned ${response.status()}`).toBeTruthy();
  expect(response.headers()["content-type"]).toContain("spreadsheetml.sheet");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.body() as never);
  const sheet = workbook.getWorksheet("KD-QT01-F03");
  expect(sheet, "Export must use Form BG sheet name").toBeTruthy();
  const form = sheet!;
  expect(form.getCell("A1").text).toContain("TRẦN ĐỨC HOMES");
  expect(form.getCell("J1").text).toContain("KD-QT01-F03");
  const headings = ["A14", "B14", "C14", "D14", "E14", "H14", "I14", "J14", "K14", "L14"].map((cell) => form.getCell(cell).text);
  expect(headings).toHaveLength(10);
  expect(headings.join(" | ")).toContain("Code");
  expect(headings.join(" | ")).toContain("Thành tiền");
  const textCells: string[] = [];
  const numberedTerms: string[] = [];
  form.eachRow((row) => row.eachCell((cell) => {
    const text = cell.text.trim();
    if (text) textCells.push(text);
    if (/^\d{1,2}\.\s/.test(text)) numberedTerms.push(text);
  }));
  expect(textCells.some((text) => text.includes("CỘNG TIỀN HÀNG"))).toBeTruthy();
  expect(textCells.some((text) => text.includes("Thuế GTGT (VAT 8%)"))).toBeTruthy();
  expect(textCells.some((text) => text.includes("TỔNG CỘNG THANH TOÁN"))).toBeTruthy();
  const uniqueTerms = [...new Set(numberedTerms)];
  expect(uniqueTerms, "Form BG must include all 12 commercial terms").toHaveLength(12);
  expect(uniqueTerms.map((term) => Number(term.match(/^(\d{1,2})\./)?.[1])).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
  const hasDraft = `${form.headerFooter?.oddHeader ?? ""}\n${textCells.join("\n")}`.includes("DRAFT");
  expect(hasDraft).toBe(expectedDraft);
  return { response, bytes: await response.body(), textCells };
}

function decodeUtf16Be(hex: string): string {
  const normalized = hex.length % 2 === 0 ? hex : `0${hex}`;
  let result = "";
  for (let index = 0; index + 3 < normalized.length; index += 4) {
    result += String.fromCharCode(Number.parseInt(normalized.slice(index, index + 4), 16));
  }
  return result;
}

function extractPdfStreams(pdf: Buffer): string[] {
  const source = pdf.toString("latin1");
  const streams: Buffer[] = [];
  const marker = /stream\r?\n/g;
  for (let match = marker.exec(source); match; match = marker.exec(source)) {
    const start = marker.lastIndex;
    const end = source.indexOf("endstream", start);
    if (end < 0) break;
    let stream = Buffer.from(source.slice(start, end).replace(/\r?\n$/, ""), "latin1");
    try { stream = inflateSync(stream); } catch { /* not every PDF stream is compressed */ }
    streams.push(stream);
    marker.lastIndex = end + "endstream".length;
  }

  // PDFKit embeds subset fonts and writes text as glyph IDs. Decode its ToUnicode
  // CMap instead of looking for human-readable strings in the compressed bytes.
  const unicodeMaps: Map<string, string>[] = [];
  for (const stream of streams) {
    const cmap = stream.toString("latin1");
    if (!cmap.includes("beginbfchar") && !cmap.includes("beginbfrange")) continue;
    const map = new Map<string, string>();
    for (const section of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const pair of section[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        map.set(pair[1].toUpperCase(), decodeUtf16Be(pair[2]));
      }
    }
    for (const section of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      const body = section[1];
      const entries = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[([\s\S]*?)\]|<([0-9A-Fa-f]+)>)/g;
      for (const range of body.matchAll(entries)) {
        const first = Number.parseInt(range[1], 16);
        const last = Number.parseInt(range[2], 16);
        const width = range[1].length;
        if (range[3] !== undefined) {
          const targets = [...range[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((entry) => entry[1]);
          targets.forEach((target, offset) => map.set((first + offset).toString(16).padStart(width, "0").toUpperCase(), decodeUtf16Be(target)));
        } else if (range[4]) {
          const base = Number.parseInt(range[4], 16);
          for (let code = first; code <= last; code += 1) map.set(code.toString(16).padStart(width, "0").toUpperCase(), decodeUtf16Be((base + code - first).toString(16)));
        }
      }
    }
    if (map.size) unicodeMaps.push(map);
  }

  const contents = streams.filter((stream) => {
    const text = stream.toString("latin1");
    return !text.includes("beginbfchar") && !text.includes("beginbfrange");
  });
  return unicodeMaps.map((unicodeMap) => {
    const decoded: string[] = [];
    for (const stream of contents) {
      const content = stream.toString("latin1");
      for (const textObject of content.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
        const body = textObject[1];
        for (const hexText of body.matchAll(/<([0-9A-Fa-f]+)>/g)) {
          const hex = hexText[1];
          const glyphWidth = 4;
          let text = "";
          for (let index = 0; index + glyphWidth <= hex.length; index += glyphWidth) {
            text += unicodeMap.get(hex.slice(index, index + glyphWidth).toUpperCase()) ?? "";
          }
          decoded.push(text);
        }
        decoded.push(...[...body.matchAll(/\(([^()]*)\)\s*Tj/g)].map((entry) => entry[1]));
      }
    }
    return decoded.join("\n");
  });
}

async function exportPdf(request: APIRequestContext, token: string, rfqId: number, rfqCode: string, expectedDraft: boolean) {
  const response = await request.get(`${API_BASE_URL}/api/v1/quotations/${rfqId}/export-pdf`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), `Customer PDF export returned ${response.status()}`).toBeTruthy();
  const body = await response.body();
  expect(body.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  const encodedRfqCode = Buffer.from([...rfqCode].flatMap((character) => [0, character.charCodeAt(0)]));
  expect(body.includes(encodedRfqCode), "PDF metadata must include the RFQ code").toBeTruthy();
  // Check the rendered content by decoding PDFKit's embedded ToUnicode CMaps.
  const decodedText = extractPdfStreams(body).join("\n").toUpperCase();
  expect(decodedText.includes("DRAFT"), "PDF content must match the draft/approved watermark state").toBe(expectedDraft);
  return body;
}

async function openRfqInTable(page: Page, rfqCode: string, detailButton: RegExp | string) {
  const search = page.getByLabel("Tìm RFQ, khách hàng hoặc Sales");
  await search.fill(rfqCode);
  const row = page.locator("tbody tr").filter({ hasText: rfqCode }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.getByRole("button", { name: detailButton }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test("RFQ approval lifecycle: Sales Manager approves 0.97; pending exports are drafts and approved exports match Form BG", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  test.skip(testInfo.project.name.includes("mobile"), "Long role lifecycle is exercised on desktop Chromium.");
  const { salesToken, quote } = await createSingleRfq(request, 0.97);
  expect(quote.approvalStatus).toBe("PENDING_SALES_MGR");
  expect(quote.totalOrderValue ?? 0).toBeLessThan(500_000_000);

  // A pending quote can be previewed/exported only as a marked draft.
  await exportPdf(request, salesToken, quote.id, quote.rfqCode, true);
  const pendingWorkbook = await exportWorkbook(request, salesToken, quote.id, true);
  expect(pendingWorkbook.textCells.join("\n")).toContain("DỰ THẢO (DRAFT)");

  await signIn(page, "sales_mgr", "/sales");
  await openRfqInTable(page, quote.rfqCode, "Xem chi tiết & duyệt");
  const approveResponsePromise = page.waitForResponse((response) => response.url().includes(`/api/v1/quotations/${quote.id}/approve`));
  await page.getByRole("dialog").getByRole("button", { name: "Phê duyệt giá" }).click();
  expect((await approveResponsePromise).ok()).toBeTruthy();
  await expect(page.getByRole("dialog")).toBeHidden();

  const manager = await loginViaApi(request, "sales_mgr");
  const detailResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}/costing-details`, {
    headers: { Authorization: `Bearer ${manager.token}` },
  });
  expect(detailResponse.ok()).toBeTruthy();
  expect((await detailResponse.json() as { approvalStatus: string }).approvalStatus).toBe("APPROVED");
  await exportPdf(request, salesToken, quote.id, quote.rfqCode, false);
  const approvedWorkbook = await exportWorkbook(request, salesToken, quote.id, false);
  expect(approvedWorkbook.textCells.join("\n")).not.toContain("DỰ THẢO (DRAFT)");
  await page.screenshot({ path: testInfo.outputPath("sales-manager-approved.png"), fullPage: true });
});

test("Pricing financial override creates v1.1 and routes a 56% baseline to Executive approval", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  test.skip(testInfo.project.name.includes("mobile"), "Long role lifecycle is exercised on desktop Chromium.");
  const { quote } = await createSingleRfq(request, 1);
  const pricing = await loginViaApi(request, "mai_pricing");

  await signIn(page, "mai_pricing", "/pricing");
  const dialog = await openRfqInTable(page, quote.rfqCode, /Costing chi tiết/i);
  await expect(dialog.getByLabel("Mỏ neo NVLVT / giá xưởng (%)")).toHaveValue("54");
  await dialog.getByLabel("Mỏ neo NVLVT / giá xưởng (%)").fill("56");
  await dialog.getByLabel("Lý do điều chỉnh (ghi vào lịch sử)").fill("E2E: baseline cost/price exception at 56 percent");
  const overrideResponsePromise = page.waitForResponse((response) => response.url().includes(`/api/v1/quotations/${quote.id}/financial-override`));
  await dialog.getByRole("button", { name: "Lưu phiên bản và cập nhật giá" }).click();
  const overrideResponse = await overrideResponsePromise;
  expect(overrideResponse.ok(), `Financial override returned ${overrideResponse.status()}`).toBeTruthy();
  const override = await overrideResponse.json() as { approvalStatus: string; quotation: { quoteVersion: string }; variance: unknown };
  expect(override.approvalStatus).toBe("PENDING_EXEC");
  expect(override.quotation.quoteVersion).toBe("v1.1");
  await expect(dialog).toContainText("Chênh lệch giá vốn giữa các phiên bản");

  const versionsResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}/versions`, {
    headers: { Authorization: `Bearer ${pricing.token}` },
  });
  expect(versionsResponse.ok()).toBeTruthy();
  const versions = await versionsResponse.json() as { versions: Array<{ version: string; changeNote: string | null }> };
  expect(versions.versions.map((version) => version.version)).toEqual(expect.arrayContaining(["v1.0", "v1.1"]));
  expect(versions.versions.find((version) => version.version === "v1.1")?.changeNote).toContain("56 percent");

  await signIn(page, "hieu_exec", "/executive");
  await page.getByRole("navigation", { name: "Executive dashboard sections" }).getByRole("button", { name: "Danh sách RFQ" }).click();
  const executiveDialog = await openRfqInTable(page, quote.rfqCode, "360° chi tiết");
  await expect(executiveDialog).toContainText("PENDING EXEC");
  const approvalResponsePromise = page.waitForResponse((response) => response.url().includes(`/api/v1/quotations/${quote.id}/approve`));
  await executiveDialog.getByRole("button", { name: "Phê duyệt giá" }).click();
  expect((await approvalResponsePromise).ok()).toBeTruthy();
  const executive = await loginViaApi(request, "hieu_exec");
  const finalResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}/costing-details`, {
    headers: { Authorization: `Bearer ${executive.token}` },
  });
  expect((await finalResponse.json() as { approvalStatus: string }).approvalStatus).toBe("APPROVED");
  await page.screenshot({ path: testInfo.outputPath("executive-exception-approved.png"), fullPage: true });
});

test("Rejection notification deep-links Sales into revision and saves the next RFQ version", async ({ browser, request }, testInfo) => {
  test.setTimeout(150_000);
  const { quote } = await createSingleRfq(request, 0.97);

  const managerPage = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  await signIn(managerPage, "sales_mgr", "/sales");
  await openRfqInTable(managerPage, quote.rfqCode, "Xem chi tiết & duyệt");
  const approvalDialog = managerPage.getByRole("dialog");
  await approvalDialog.getByLabel("Lý do từ chối hoặc yêu cầu chỉnh sửa").fill("Khách yêu cầu điều chỉnh khối lượng");
  const rejectionPromise = managerPage.waitForResponse((response) => response.url().includes(`/api/v1/quotations/${quote.id}/approve`));
  await approvalDialog.getByRole("button", { name: "Từ chối / Yêu cầu sửa" }).click();
  expect((await rejectionPromise).ok()).toBeTruthy();
  const sales = await loginViaApi(request, "sales_staff");
  const rejectedResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}`, {
    headers: { Authorization: `Bearer ${sales.token}` },
  });
  const rejectedDetail = await rejectedResponse.json() as { approvalStatus: string; rejectionReason: string };
  expect(rejectedDetail.approvalStatus).toBe("REJECTED");
  expect(rejectedDetail.rejectionReason).toContain("điều chỉnh khối lượng");

  const salesPage = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  await signIn(salesPage, "sales_staff", "/sales");
  const bell = salesPage.locator('button[aria-label^="Thông báo chưa đọc"]');
  await expect(bell).toBeVisible();
  await bell.click();
  const panel = salesPage.getByRole("region", { name: "Thông báo gần đây" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button").filter({ hasText: quote.rfqCode }).first().click();
  await expect(salesPage.getByText(new RegExp(`ĐANG CHỈNH SỬA RFQ #${quote.rfqCode}`))).toBeVisible({ timeout: 30_000 });
  await expect(salesPage.getByText("Khách yêu cầu điều chỉnh khối lượng")).toBeVisible();

  await salesPage.screenshot({ path: testInfo.outputPath("revision-banner-deep-link.png"), fullPage: true });
  const form = salesPage.locator("main form").first();
  const quantity = form.locator("label").filter({ hasText: "Diện tích" }).locator('input[type="number"]').first();
  await quantity.fill("2");
  const calculateResponsePromise = salesPage.waitForResponse((response) => response.url().includes("/api/v1/quotations/calculate") && response.request().method() === "POST");
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  const calculateResponse = await calculateResponsePromise;
  const calculatePayload = await calculateResponse.json() as { isCalculated?: boolean; status?: string; message?: string; error?: string };
  expect(calculateResponse.ok(), `Revision recalculation failed (${calculateResponse.status()}): ${JSON.stringify(calculatePayload)}`).toBeTruthy();
  expect(calculatePayload.isCalculated, `Revision recalculation did not produce a quote: ${JSON.stringify(calculatePayload)}`).toBeTruthy();
  // The save action belongs to the adjacent quote result panel, not the input form.
  const revisionSaveButton = salesPage.locator('section[aria-live="polite"] button').first();
  await expect(revisionSaveButton).toBeVisible({ timeout: 30_000 });
  await revisionSaveButton.click();
  const reasonDialog = salesPage.getByRole("dialog", { name: "Lý do cập nhật đơn hàng" });
  await reasonDialog.locator("textarea").fill("Khách xác nhận lại khối lượng 2 m²");
  const revisePromise = salesPage.waitForResponse((response) => response.url().endsWith(`/api/v1/quotations/${quote.id}/revise`));
  await reasonDialog.getByRole("button", { name: "Lưu cập nhật" }).click();
  const reviseResponse = await revisePromise;
  expect(reviseResponse.ok(), `Sales revision returned ${reviseResponse.status()}`).toBeTruthy();
  const revisedPayload = await reviseResponse.json() as { quotation: { quoteVersion: string; areaSqm: number }; approvalStatus: string };
  expect(revisedPayload.quotation.quoteVersion).toBe("v1.1");
  expect(revisedPayload.quotation.areaSqm).toBe(2);
  expect(revisedPayload.approvalStatus).not.toBe("REJECTED");
  await salesPage.screenshot({ path: testInfo.outputPath("revision-saved-v1.1.png"), fullPage: true });
  await managerPage.close();
  await salesPage.close();
});

test("Technical BOM role receives masked API data and sees no financial values in the RFQ drawer", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  test.skip(testInfo.project.name.includes("mobile"), "Technical BOM drawer verification runs once on desktop Chromium.");
  const { quote } = await createSingleRfq(request, 1);
  const technical = await loginViaApi(request, "tech_staff");
  const response = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}/costing-details`, {
    headers: { Authorization: `Bearer ${technical.token}` },
  });
  expect(response.ok()).toBeTruthy();
  const body = await response.json() as Record<string, unknown>;
  for (const field of ["proposedPriceVnd", "calculatedFactoryCost", "baseTargetPriceVnd", "salesMultiplier", "costBreakdown", "costPriceRatioPercent", "grossMarginPercent", "processSteps"]) {
    expect(body, `Technical API must not expose ${field}`).not.toHaveProperty(field);
  }
  const serialized = JSON.stringify(body);
  expect(serialized).not.toMatch(/"(?:unitCostVnd|totalCostVnd|directMaterialCostVnd|factoryCostVnd|grossMarginPercent|costPriceRatio)"\s*:/i);

  await signIn(page, "tech_staff", "/technical");
  const dialog = await openRfqInTable(page, quote.rfqCode, "BOM kỹ thuật");
  await expect(dialog).toContainText("Quy cách");
  await expect(dialog).toContainText(/phôi thô/i);
  await expect(dialog).toContainText("Yield");
  await expect(dialog).not.toContainText(/Gross Margin|Cost\/Price|Giá chào|Giá vốn|VNĐ|VND|USD|₫|\$/i);
  await page.screenshot({ path: testInfo.outputPath("technical-bom-masked.png"), fullPage: true });
});

test("Pricing Manager adds a material SKU to a multi-item RFQ and persists a versioned variance", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  test.skip(testInfo.project.name.includes("mobile"), "Pricing override workflow runs once on desktop Chromium.");
  const { quote } = await createMultiItemRfq(request);
  const pricing = await loginViaApi(request, "mai_pricing");
  const skuResponse = await request.get(`${API_BASE_URL}/api/v1/masters/prices?status=PUBLISHED&limit=100&page=1`, {
    headers: { Authorization: `Bearer ${pricing.token}` },
  });
  expect(skuResponse.ok()).toBeTruthy();
  const skuPayload = await skuResponse.json() as { items: Array<{ materialCode: string; unitPriceVnd: number | null; unitPriceUsd: number | null }> };
  const sku = skuPayload.items.find((item) => (item.unitPriceVnd ?? 0) > 0 || (item.unitPriceUsd ?? 0) > 0);
  expect(sku, "The isolated Price Bank must expose at least one published, priced SKU").toBeTruthy();

  await signIn(page, "mai_pricing", "/pricing");
  const dialog = await openRfqInTable(page, quote.rfqCode, /Costing chi tiết/i);
  const item = dialog.getByText(/Hạng mục 1 ·/).first();
  await item.click();
  await dialog.getByLabel("Tìm SKU vật tư hạng mục 1").fill(sku!.materialCode);
  await dialog.getByLabel("Số lượng SKU hạng mục 1").fill("1");
  const addResponsePromise = page.waitForResponse((response) => response.url().includes(`/api/v1/quotations/${quote.id}/items/qa-item-1/materials`));
  await dialog.getByRole("button", { name: "Thêm SKU" }).click();
  const addResponse = await addResponsePromise;
  expect(addResponse.ok(), `Adding the material SKU returned ${addResponse.status()}`).toBeTruthy();
  await expect(dialog).toContainText(sku!.materialCode);
  await expect(dialog).toContainText(sku!.materialName);
  const addPayload = await addResponse.json() as { items: Array<{ accessoryItems?: Array<{ skuCode: string }> }> };
  expect(addPayload.items[0]?.accessoryItems?.some((row) => row.skuCode === sku!.materialCode)).toBeTruthy();
  await expect(dialog).toContainText("Chênh lệch giá vốn giữa các phiên bản");

  const versionsResponse = await request.get(`${API_BASE_URL}/api/v1/quotations/${quote.id}/versions`, {
    headers: { Authorization: `Bearer ${pricing.token}` },
  });
  expect(versionsResponse.ok()).toBeTruthy();
  const versionPayload = await versionsResponse.json() as { versions: Array<{ version: string; changeNote: string | null }> };
  expect(versionPayload.versions.some((version) => version.version === "v1.1" && version.changeNote?.includes(sku!.materialCode))).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath("pricing-multi-item-sku-variance.png"), fullPage: true });
});

test("Sales revision pre-fills and updates every item in a multi-item RFQ", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  test.skip(testInfo.project.name.includes("mobile"), "Multi-item revision workflow runs once on desktop Chromium.");
  const { quote } = await createMultiItemRfq(request, true);

  await signIn(page, "sales_staff", "/sales");
  const search = page.getByLabel("Tìm RFQ, khách hàng hoặc Sales");
  await search.fill(quote.rfqCode);
  const row = page.locator("tbody tr").filter({ hasText: quote.rfqCode }).first();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Sửa RFQ" }).click();
  await expect(page.getByText(new RegExp(`ĐANG CHỈNH SỬA RFQ #${quote.rfqCode}`))).toBeVisible();
  await expect(page.getByText("Hạng mục #2 ·")).toBeVisible();

  const form = page.locator("main form").first();
  const primaryQuantity = form.locator("label").filter({ hasText: "Diện tích" }).locator('input[type="number"]').first();
  await expect(primaryQuantity).toHaveValue("2");
  await page.getByRole("button", { name: "✏️ Sửa" }).click();
  const itemDialog = page.getByRole("dialog", { name: "Hạng mục #2" });
  const secondQuantity = itemDialog.locator("label").filter({ hasText: "Diện tích / số lượng của hạng mục" }).locator('input[type="number"]');
  await expect(secondQuantity).toHaveValue("3");
  await secondQuantity.fill("4");
  await itemDialog.getByRole("button", { name: "Lưu hạng mục" }).click();
  await primaryQuantity.fill("5");

  const calculatePromise = page.waitForResponse((response) => response.url().includes("/api/v1/quotations/calculate") && response.request().method() === "POST");
  await form.getByRole("button", { name: /Tính Giá Nhanh/i }).click();
  const calculateResponse = await calculatePromise;
  expect(calculateResponse.ok(), `Multi-item recalculation returned ${calculateResponse.status()}`).toBeTruthy();
  const preview = page.getByRole("dialog", { name: "Bảng giá nhanh" });
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "Đóng" }).click();

  const updateButton = page.locator('section[aria-live="polite"]').getByRole("button", { name: "💾 Cập nhật RFQ" });
  await expect(updateButton).toBeVisible();
  await updateButton.click();
  const reasonDialog = page.getByRole("dialog", { name: "Lý do cập nhật đơn hàng" });
  await reasonDialog.locator("textarea").fill("E2E: cập nhật số lượng của cả hai hạng mục");
  const revisePromise = page.waitForResponse((response) => response.url().endsWith(`/api/v1/quotations/${quote.id}/revise`));
  await reasonDialog.getByRole("button", { name: "Lưu cập nhật" }).click();
  const reviseResponse = await revisePromise;
  const revised = await reviseResponse.json() as { quotation: { quoteVersion: string; areaSqm: number }; items: Array<{ id: string; quantity: number }> };
  expect(reviseResponse.ok(), `Multi-item revision returned ${reviseResponse.status()}: ${JSON.stringify(revised)}`).toBeTruthy();
  expect(revised.quotation.quoteVersion).toBe("v1.1");
  expect(revised.quotation.areaSqm).toBe(9);
  expect(revised.items).toHaveLength(2);
  expect(revised.items.map((item) => item.quantity)).toEqual([5, 4]);
  await page.screenshot({ path: testInfo.outputPath("sales-multi-item-revision-v1.1.png"), fullPage: true });
});
