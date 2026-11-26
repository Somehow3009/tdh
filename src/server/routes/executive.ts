import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const prisma = new PrismaClient();
const router = Router();
router.use(requireAuth);

router.get("/summary", async (request: AuthenticatedRequest, response) => {
  if (request.auth?.role !== "EXECUTIVE") {
    response.status(403).json({ error: "Executive role required" });
    return;
  }
  const quotations = await prisma.rfqQuotation.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, rfqCode: true, customerName: true, productCategory: true, specType: true,
      areaSqm: true, salesMultiplier: true, calculatedFactoryCost: true, proposedPriceVnd: true,
      approvalStatus: true, slaStatus: true, slaDeadline: true, createdAt: true,
    },
  });
  const pipelineValueVnd = quotations.reduce((sum, quote) => sum + quote.proposedPriceVnd * quote.areaSqm, 0);
  const grossProfitVnd = quotations.reduce((sum, quote) => sum + (quote.proposedPriceVnd - quote.calculatedFactoryCost) * quote.areaSqm, 0);
  const factoryGrossMarginPercent = pipelineValueVnd > 0 ? grossProfitVnd / pipelineValueVnd * 100 : 0;
  const estimatedNetMarginPercent = factoryGrossMarginPercent - 11;
  const estimatedEbitPercent = estimatedNetMarginPercent - 17;
  response.json({
    marginBasis: "Weighted by proposed quotation value across the latest 100 RFQs",
    quotations,
    metrics: {
      quotationCount: quotations.length,
      pendingApprovals: quotations.filter((quote) => quote.approvalStatus.startsWith("PENDING")).length,
      pipelineValueVnd,
      factoryGrossMarginPercent,
      estimatedNetMarginPercent,
      ebitPercent: estimatedEbitPercent,
      financialMetricNote: "Factory gross margin = (proposed price − factory cost) / proposed price. Estimated net margin = factory gross margin − 11 percentage points; estimated EBIT = net margin − 17 points.",
    },
  });
});

export default router;
