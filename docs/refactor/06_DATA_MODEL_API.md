# 06. Dữ liệu, API và lịch sử

## 1. Data groups

### Organization

- User
- Role
- Department
- Team
- TeamMembership
- AuthorityLevel
- Delegation
- Permission

### Product Master

- Product
- ProductProfile
- CatalogCode
- Material
- FinishLayer
- Treatment
- SurfaceFinish
- DimensionSpec
- UnitOfMeasure
- BOM
- ProductImage
- CatalogImportBatch
- CatalogImportAudit

### Pricing

- PriceBank
- RawMaterialPrice
- ExchangeRate
- TechnicalNorm
- CostingProfile
- MarginPolicy
- Fee
- PriceVersion
- NormVersion

### Quotation

- Quotation
- QuotationVersion
- QuotationItem
- QuotationItemConfiguration
- LinePricing
- OrderPricing
- CommercialTerms
- CustomerMarket
- ExportDocument
- ApprovalStage
- ApprovalDecision
- DealOutcome
- QuotationAudit
- StatusHistory
- RevisionHistory

### Workflow

- Notification
- ApprovalRule
- RoutingAssignment
- SLA
- TeamScope
- Comment

## 2. Critical data fields

Quotation tối thiểu:

- `id`
- `number`
- `ownerUserId`
- `teamId`
- `customerName`
- `projectName`
- `marketCode`
- `approvalStatus`
- `dealStatus`
- `preVatTotal`
- `vatRate`
- `vatAmount`
- `feeTotal`
- `payableTotal`
- `currentVersion`
- `catalogVersion`
- `priceVersion`
- `technicalNormVersion`
- `commercialTermsVersion`
- `createdAt`
- `updatedAt`
- `approvedAt`
- `rejectedAt`
- `wonLostAt`

QuotationItem tối thiểu:

- `id`
- `quotationId`
- `catalogCode`
- `profileId`
- `materialCode`
- `finishCode`
- `treatmentCode`
- `surfaceFinishCode`
- `thicknessMm`
- `widthMm`
- `lengthMm`
- `unitCode`
- `quantity`
- `systemBaseUnitPrice`
- `lineMultiplier`
- `lineAdjustmentReason`
- `quotedUnitPrice`
- `lineTotal`
- `customerNote`
- `internalNote`

## 3. Version rules

- Catalog/price/technical master: immutable published versions.
- Quote: immutable snapshots per version.
- Quote revision: tạo version mới, không đè version cũ.
- Approved quote: read-only về pricing/workflow mutation.
- Comment hoặc notification không làm thay đổi quote version.
- Recalculate chỉ là revision/action có audit.

## 4. API boundaries

### Organization

- `GET /users`
- `GET /teams`
- `POST /users`
- `PATCH /users/:id`
- `POST /delegations`
- `PATCH /delegations/:id`

### Catalog/Pricing

- `POST /catalog/import-preview`
- `POST /catalog/import-apply`
- `POST /catalog/versions/:id/approve`
- `GET /catalog/options`
- `GET /catalog/options/:profileId`
- `POST /costing/calculate`
- `POST /costing/resolve-missing-data`

### Quotation

- `POST /quotations`
- `GET /quotations/:id`
- `PATCH /quotations/:id`
- `POST /quotations/:id/revisions`
- `POST /quotations/:id/submit`
- `POST /quotations/:id/return`
- `POST /quotations/:id/approve`
- `POST /quotations/:id/reject`
- `POST /quotations/:id/deal-status`
- `GET /quotations/:id/history`
- `GET /quotations/:id/pdf`
- `GET /quotations/:id/xlsx`

Endpoint tên thực tế có thể khác, nhưng contract phải bảo đảm các action và quyền tương ứng.

## 5. API behavior

- Validate toàn bộ request ở backend.
- Reject draft/calculate khi thiếu master data.
- Một quote final không được revise.
- Approver không được approve ngoài stage.
- Approver không được approve nếu không thuộc scope.
- Sales chỉ sửa quote mình sở hữu.
- Customer payload không chứa factory cost/margin.
- API trả mã lỗi rõ ràng:
  - `403` khi không đủ quyền.
  - `409` khi trạng thái hoặc revision conflict.
  - `422` khi thiếu field hoặc data chưa hợp lệ.

## 6. Audit

Audit bắt buộc cho:

- Import catalog/price/technical.
- Create, revise, submit, return, approve, reject.
- Change line multiplier.
- Change order multiplier.
- Change advance payment.
- Change commercial terms.
- Change deal status.
- Change account/role/team/delegation.
- Export PDF/Excel.
- Recalculate.

Mỗi audit lưu:

- actor.
- role.
- team/department.
- timestamp.
- quote/action.
- before values.
- after values.
- source/reason.
- IP hoặc session nếu có policy.

