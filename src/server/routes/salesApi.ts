import { Router } from "express";
import { PrismaClient } from "@prisma/client";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const router = Router();
const prisma = new PrismaClient();

router.use(requireAuth);

router.get("/sales-catalog", async (_request: AuthenticatedRequest, response) => {
  const catalog = await prisma.salesProductCatalog.findMany({
    where: { isActive: true },
    orderBy: [{ salesSku: "asc" }, { id: "asc" }],
  });
  response.json({ products: catalog.map((product) => ({
    id: product.id.toString(),
    salesSku: product.salesSku,
    productName: product.productName,
    category: product.category,
    defaultCostingProfileId: product.defaultCostingProfileId?.toString() ?? null,
    supportedUnitsJson: product.supportedUnitsJson ?? '["m2", "m3", "m_dai", "thanh"]',
  })) });
});

router.post("/calculate", (_request: AuthenticatedRequest, response) => {
  response.status(410).json({
    error: "This legacy pricing route is disabled. Calculate quotations through /api/v1/quotations/calculate.",
  });
});

router.post("/submit", (_request, response) => {
  response.status(410).json({
    error: "This legacy submission route is disabled. Submit quotations through /api/v1/quotations/create.",
  });
});

export default router;
