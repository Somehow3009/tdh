import { test, expect } from "@playwright/test";
import { loginViaUi } from "./support/session";

const portals = [
  { username: "sales_mgr", route: "/sales", heading: "Điều hành báo giá Sales" },
  { username: "dung_tech", route: "/technical", heading: "Quản trị định mức & BOM" },
  { username: "tech_staff", route: "/technical", heading: "Tiếp nhận và bóc BOM" },
  { username: "mai_pricing", route: "/pricing", heading: "Bàn điều hành Báo giá" },
  { username: "pricing_staff", route: "/pricing", heading: "Tra cứu Ngân hàng Giá" },
  { username: "hieu_exec", route: "/executive", heading: "Bảng điều hành báo giá" },
  { username: "admin_khang", route: "/admin/users", heading: "Tài khoản người dùng" },
];

for (const portal of portals) {
  test(`${portal.username} can open the authorized portal`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes("mobile"), "Role portal access checks run once in the desktop project.");
    test.setTimeout(90_000);

    const pageErrors: string[] = [];
    const apiErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => {
      if (response.url().includes("/api/v1/") && response.status() >= 500) apiErrors.push(`${response.status()} ${response.url()}`);
    });

    await loginViaUi(page, portal.username, portal.route);
    await expect(page.getByRole("heading", { name: portal.heading, exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    expect(apiErrors).toEqual([]);
  });
}
