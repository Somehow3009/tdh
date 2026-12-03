BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- CreateTable
CREATE TABLE [dbo].[User] (
    [id] INT NOT NULL IDENTITY(1,1),
    [username] NVARCHAR(100) NOT NULL,
    [passwordHash] NVARCHAR(1000) NOT NULL,
    [fullName] NVARCHAR(1000) NOT NULL,
    [role] NVARCHAR(32) NOT NULL,
    [departmentCode] NVARCHAR(32) NOT NULL,
    [positionLevel] NVARCHAR(32) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [User_isActive_df] DEFAULT 1,
    [managerId] INT,
    [mustChangePassword] BIT NOT NULL CONSTRAINT [User_mustChangePassword_df] DEFAULT 0,
    [passwordChangedAt] DATETIME2,
    [lastPasswordResetAt] DATETIME2,
    [lastPasswordResetById] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [User_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [User_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [User_username_key] UNIQUE NONCLUSTERED ([username])
);

-- CreateTable
CREATE TABLE [dbo].[PriceBank] (
    [id] INT NOT NULL IDENTITY(1,1),
    [materialCode] NVARCHAR(100) NOT NULL,
    [materialName] NVARCHAR(1000) NOT NULL,
    [unit] NVARCHAR(1000),
    [unitPriceVnd] FLOAT(53),
    [unitPriceUsd] FLOAT(53),
    [priceCurrency] NVARCHAR(1000) NOT NULL CONSTRAINT [PriceBank_priceCurrency_df] DEFAULT 'VND',
    [sourceWorkbook] NVARCHAR(1000),
    [sourceWorksheet] NVARCHAR(1000),
    [sourceCell] NVARCHAR(1000),
    [materialGroup] NVARCHAR(1000) NOT NULL CONSTRAINT [PriceBank_materialGroup_df] DEFAULT 'OTHER',
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [PriceBank_status_df] DEFAULT 'ACTIVE',
    [priceVersion] NVARCHAR(50) NOT NULL CONSTRAINT [PriceBank_priceVersion_df] DEFAULT 'price_v2026.1',
    [isActive] BIT NOT NULL CONSTRAINT [PriceBank_isActive_df] DEFAULT 1,
    [createdById] INT,
    [approvedById] INT,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PriceBank_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PriceBank_materialCode_priceVersion_key] UNIQUE NONCLUSTERED ([materialCode],[priceVersion])
);

-- CreateTable
CREATE TABLE [dbo].[PriceHistory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [priceBankId] INT NOT NULL,
    [materialCode] NVARCHAR(100) NOT NULL,
    [oldUnitPriceVnd] FLOAT(53),
    [newUnitPriceVnd] FLOAT(53),
    [oldUnitPriceUsd] FLOAT(53),
    [newUnitPriceUsd] FLOAT(53),
    [oldCurrency] NVARCHAR(1000),
    [newCurrency] NVARCHAR(1000),
    [oldUnit] NVARCHAR(1000),
    [newUnit] NVARCHAR(1000),
    [changedByUserId] INT NOT NULL,
    [changedAt] DATETIME2 NOT NULL CONSTRAINT [PriceHistory_changedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PriceHistory_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[TechnicalNorm] (
    [id] INT NOT NULL IDENTITY(1,1),
    [structureType] NVARCHAR(100) NOT NULL,
    [woodYieldFactor] FLOAT(53) NOT NULL,
    [glueNormKgSqm] FLOAT(53) NOT NULL,
    [normVersion] NVARCHAR(50) NOT NULL CONSTRAINT [TechnicalNorm_normVersion_df] DEFAULT 'norm_v2026.1',
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [TechnicalNorm_status_df] DEFAULT 'ACTIVE',
    [isActive] BIT NOT NULL CONSTRAINT [TechnicalNorm_isActive_df] DEFAULT 1,
    [createdById] INT,
    [approvedById] INT,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TechnicalNorm_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [TechnicalNorm_structureType_normVersion_key] UNIQUE NONCLUSTERED ([structureType],[normVersion])
);

-- CreateTable
CREATE TABLE [dbo].[ProductCostingProfile] (
    [id] INT NOT NULL IDENTITY(1,1),
    [profileCode] NVARCHAR(100) NOT NULL,
    [profileVersion] NVARCHAR(50) NOT NULL CONSTRAINT [ProductCostingProfile_profileVersion_df] DEFAULT 'workbook_v1',
    [productCategory] NVARCHAR(100) NOT NULL,
    [productName] NVARCHAR(1000) NOT NULL,
    [structureType] NVARCHAR(1000),
    [woodSpecies] NVARCHAR(1000),
    [finishType] NVARCHAR(1000),
    [thicknessMm] FLOAT(53),
    [widthMm] FLOAT(53),
    [lengthMm] FLOAT(53),
    [unit] NVARCHAR(1000),
    [sourceCurrency] NVARCHAR(1000),
    [sourceExchangeRate] FLOAT(53),
    [baselineCostVnd] FLOAT(53),
    [baselineCostUsd] FLOAT(53),
    [baselineUnitPriceUsd] FLOAT(53),
    [baselineUnitPriceVnd] FLOAT(53),
    [baselineCostPriceRatio] FLOAT(53),
    [baselineEbitPercent] FLOAT(53),
    [bomJson] NVARCHAR(max) NOT NULL,
    [calculationJson] NVARCHAR(max) NOT NULL,
    [sourceWorkbook] NVARCHAR(1000) NOT NULL,
    [sourceWorksheet] NVARCHAR(1000) NOT NULL,
    [sourceRow] INT NOT NULL,
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [ProductCostingProfile_status_df] DEFAULT 'ACTIVE',
    [isActive] BIT NOT NULL CONSTRAINT [ProductCostingProfile_isActive_df] DEFAULT 1,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ProductCostingProfile_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ProductCostingProfile_profileCode_profileVersion_key] UNIQUE NONCLUSTERED ([profileCode],[profileVersion])
);

-- CreateTable
CREATE TABLE [dbo].[RfqQuotation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [rfqCode] NVARCHAR(100) NOT NULL,
    [customerName] NVARCHAR(1000) NOT NULL,
    [productCategory] NVARCHAR(1000) NOT NULL,
    [specType] NVARCHAR(1000) NOT NULL,
    [woodFaceType] NVARCHAR(1000) NOT NULL,
    [subFramePackage] NVARCHAR(1000),
    [areaSqm] FLOAT(53) NOT NULL,
    [quantity] FLOAT(53),
    [quantityUnit] NVARCHAR(1000),
    [costingProfileId] INT,
    [costingProfileCode] NVARCHAR(1000),
    [costingProfileSnapshotJson] NVARCHAR(max),
    [salesMultiplier] FLOAT(53) NOT NULL CONSTRAINT [RfqQuotation_salesMultiplier_df] DEFAULT 1.0,
    [calculatedFactoryCost] FLOAT(53) NOT NULL,
    [proposedPriceVnd] FLOAT(53) NOT NULL,
    [quoteVersion] NVARCHAR(1000) NOT NULL CONSTRAINT [RfqQuotation_quoteVersion_df] DEFAULT 'v1.0',
    [approvalStatus] NVARCHAR(50) NOT NULL CONSTRAINT [RfqQuotation_approvalStatus_df] DEFAULT 'AUTO_APPROVED',
    [slaStatus] NVARCHAR(20) NOT NULL CONSTRAINT [RfqQuotation_slaStatus_df] DEFAULT 'GREEN',
    [createdByUserId] INT NOT NULL,
    [assignedManagerId] INT,
    [pricingApprovedByUserId] INT,
    [pricingApprovedAt] DATETIME2,
    [executiveApprovedByUserId] INT,
    [executiveApprovedAt] DATETIME2,
    [rejectionReason] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RfqQuotation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [slaDeadline] DATETIME2,
    [estimateSlaDeadline] DATETIME2,
    [isLocked] BIT NOT NULL CONSTRAINT [RfqQuotation_isLocked_df] DEFAULT 0,
    [lockedAt] DATETIME2,
    [lockedByUserId] INT,
    [currentStageDepartment] NVARCHAR(32),
    [stageStartedAt] DATETIME2,
    [stageDeadline] DATETIME2,
    [completedAt] DATETIME2,
    [totalDurationMinutes] INT,
    [isPriority] BIT NOT NULL CONSTRAINT [RfqQuotation_isPriority_df] DEFAULT 0,
    [priorityAt] DATETIME2,
    [priorityByUserId] INT,
    CONSTRAINT [RfqQuotation_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RfqQuotation_rfqCode_key] UNIQUE NONCLUSTERED ([rfqCode])
);

-- CreateTable
CREATE TABLE [dbo].[RfqStatusLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [rfqId] INT NOT NULL,
    [fromDepartment] NVARCHAR(1000),
    [toDepartment] NVARCHAR(32),
    [entryTime] DATETIME2 NOT NULL,
    [exitTime] DATETIME2,
    [durationMinutes] INT,
    [actionType] NVARCHAR(1000),
    [actionNote] NVARCHAR(1000),
    [actionByUserId] INT,
    CONSTRAINT [RfqStatusLog_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[RfqBomItem] (
    [id] INT NOT NULL IDENTITY(1,1),
    [rfqQuotationId] INT NOT NULL,
    [componentCode] NVARCHAR(1000),
    [componentName] NVARCHAR(1000) NOT NULL,
    [costCategory] NVARCHAR(50) NOT NULL,
    [thicknessMm] FLOAT(53),
    [widthMm] FLOAT(53),
    [lengthMm] FLOAT(53),
    [quantityPerSqm] FLOAT(53) NOT NULL CONSTRAINT [RfqBomItem_quantityPerSqm_df] DEFAULT 1,
    [yieldFactor] FLOAT(53) NOT NULL CONSTRAINT [RfqBomItem_yieldFactor_df] DEFAULT 1,
    [netVolumeM3] FLOAT(53),
    [grossVolumeM3] FLOAT(53),
    [chemicalTreatment] NVARCHAR(1000),
    [glueType] NVARCHAR(1000),
    [glueNormKgM2] FLOAT(53),
    [paintType] NVARCHAR(1000),
    [paintAreaM2] FLOAT(53),
    [unitCostVnd] FLOAT(53) NOT NULL,
    [totalCostVnd] FLOAT(53) NOT NULL,
    [updatedByUserId] INT,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RfqBomItem_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[RfqCostBreakdown] (
    [id] INT NOT NULL IDENTITY(1,1),
    [rfqQuotationId] INT NOT NULL,
    [woodCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_woodCostVnd_df] DEFAULT 0,
    [plywoodCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_plywoodCostVnd_df] DEFAULT 0,
    [thermoCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_thermoCostVnd_df] DEFAULT 0,
    [h3TreatmentCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_h3TreatmentCostVnd_df] DEFAULT 0,
    [glueCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_glueCostVnd_df] DEFAULT 0,
    [paintCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_paintCostVnd_df] DEFAULT 0,
    [packagingCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_packagingCostVnd_df] DEFAULT 0,
    [totalDirectMaterialCostVnd] FLOAT(53) NOT NULL,
    [directLaborCostVnd] FLOAT(53) NOT NULL,
    [factoryOverheadCostVnd] FLOAT(53) NOT NULL,
    [totalFactoryCostVnd] FLOAT(53) NOT NULL,
    [costPriceRatio] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_costPriceRatio_df] DEFAULT 0.54,
    [proposedPriceVnd] FLOAT(53) NOT NULL,
    [grossMarginPercent] FLOAT(53) NOT NULL,
    [operatingCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_operatingCostVnd_df] DEFAULT 0,
    [indirectSalaryCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_indirectSalaryCostVnd_df] DEFAULT 0,
    [financialCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_financialCostVnd_df] DEFAULT 0,
    [depreciationCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_depreciationCostVnd_df] DEFAULT 0,
    [contingencyCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_contingencyCostVnd_df] DEFAULT 0,
    [ebitCostVnd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_ebitCostVnd_df] DEFAULT 0,
    [exchangeRateUsd] FLOAT(53) NOT NULL CONSTRAINT [RfqCostBreakdown_exchangeRateUsd_df] DEFAULT 26100,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RfqCostBreakdown_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RfqCostBreakdown_rfqQuotationId_key] UNIQUE NONCLUSTERED ([rfqQuotationId])
);

-- CreateTable
CREATE TABLE [dbo].[RfqVersionHistory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [quotationId] INT NOT NULL,
    [version] NVARCHAR(50) NOT NULL,
    [snapshotJson] NVARCHAR(max) NOT NULL,
    [changedByUserId] INT NOT NULL,
    [changeNote] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RfqVersionHistory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RfqVersionHistory_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RfqVersionHistory_quotationId_version_key] UNIQUE NONCLUSTERED ([quotationId],[version])
);

-- CreateTable
CREATE TABLE [dbo].[SystemSetting] (
    [settingKey] NVARCHAR(100) NOT NULL,
    [numberValue] FLOAT(53) NOT NULL,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SystemSetting_pkey] PRIMARY KEY CLUSTERED ([settingKey])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PriceHistory_priceBankId_changedAt_idx] ON [dbo].[PriceHistory]([priceBankId], [changedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PriceHistory_materialCode_changedAt_idx] ON [dbo].[PriceHistory]([materialCode], [changedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProductCostingProfile_productCategory_isActive_status_idx] ON [dbo].[ProductCostingProfile]([productCategory], [isActive], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqQuotation_currentStageDepartment_stageDeadline_idx] ON [dbo].[RfqQuotation]([currentStageDepartment], [stageDeadline]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqQuotation_isPriority_stageDeadline_idx] ON [dbo].[RfqQuotation]([isPriority], [stageDeadline]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqStatusLog_rfqId_entryTime_idx] ON [dbo].[RfqStatusLog]([rfqId], [entryTime]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqStatusLog_toDepartment_exitTime_idx] ON [dbo].[RfqStatusLog]([toDepartment], [exitTime]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqBomItem_rfqQuotationId_costCategory_idx] ON [dbo].[RfqBomItem]([rfqQuotationId], [costCategory]);

-- AddForeignKey
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_managerId_fkey] FOREIGN KEY ([managerId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_lastPasswordResetById_fkey] FOREIGN KEY ([lastPasswordResetById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PriceBank] ADD CONSTRAINT [PriceBank_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PriceBank] ADD CONSTRAINT [PriceBank_approvedById_fkey] FOREIGN KEY ([approvedById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PriceHistory] ADD CONSTRAINT [PriceHistory_priceBankId_fkey] FOREIGN KEY ([priceBankId]) REFERENCES [dbo].[PriceBank]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PriceHistory] ADD CONSTRAINT [PriceHistory_changedByUserId_fkey] FOREIGN KEY ([changedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TechnicalNorm] ADD CONSTRAINT [TechnicalNorm_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TechnicalNorm] ADD CONSTRAINT [TechnicalNorm_approvedById_fkey] FOREIGN KEY ([approvedById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_createdByUserId_fkey] FOREIGN KEY ([createdByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_assignedManagerId_fkey] FOREIGN KEY ([assignedManagerId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_pricingApprovedByUserId_fkey] FOREIGN KEY ([pricingApprovedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_executiveApprovedByUserId_fkey] FOREIGN KEY ([executiveApprovedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_lockedByUserId_fkey] FOREIGN KEY ([lockedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_costingProfileId_fkey] FOREIGN KEY ([costingProfileId]) REFERENCES [dbo].[ProductCostingProfile]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqStatusLog] ADD CONSTRAINT [RfqStatusLog_rfqId_fkey] FOREIGN KEY ([rfqId]) REFERENCES [dbo].[RfqQuotation]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqBomItem] ADD CONSTRAINT [RfqBomItem_rfqQuotationId_fkey] FOREIGN KEY ([rfqQuotationId]) REFERENCES [dbo].[RfqQuotation]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqBomItem] ADD CONSTRAINT [RfqBomItem_updatedByUserId_fkey] FOREIGN KEY ([updatedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqCostBreakdown] ADD CONSTRAINT [RfqCostBreakdown_rfqQuotationId_fkey] FOREIGN KEY ([rfqQuotationId]) REFERENCES [dbo].[RfqQuotation]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqVersionHistory] ADD CONSTRAINT [RfqVersionHistory_quotationId_fkey] FOREIGN KEY ([quotationId]) REFERENCES [dbo].[RfqQuotation]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RfqVersionHistory] ADD CONSTRAINT [RfqVersionHistory_changedByUserId_fkey] FOREIGN KEY ([changedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Domain constraints for SQL Server string-backed enums
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_role_check] CHECK ([role] IN (N'SYSTEM_ADMIN', N'SALES_STAFF', N'SALES_MANAGER', N'TECH_STAFF', N'TECH_MANAGER', N'PRICING_STAFF', N'PRICING_MANAGER', N'EXECUTIVE'));
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_departmentCode_check] CHECK ([departmentCode] IN (N'ADMIN', N'SALES', N'TECHNICAL', N'PRICING', N'EXECUTIVE'));
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_positionLevel_check] CHECK ([positionLevel] IN (N'MANAGER', N'STAFF'));
ALTER TABLE [dbo].[PriceBank] ADD CONSTRAINT [PriceBank_status_check] CHECK ([status] IN (N'DRAFT', N'PENDING_APPROVAL', N'ACTIVE', N'ARCHIVED'));
ALTER TABLE [dbo].[TechnicalNorm] ADD CONSTRAINT [TechnicalNorm_status_check] CHECK ([status] IN (N'DRAFT', N'PENDING_APPROVAL', N'ACTIVE', N'ARCHIVED'));
ALTER TABLE [dbo].[ProductCostingProfile] ADD CONSTRAINT [ProductCostingProfile_status_check] CHECK ([status] IN (N'DRAFT', N'PENDING_APPROVAL', N'ACTIVE', N'ARCHIVED'));
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_approvalStatus_check] CHECK ([approvalStatus] IN (N'DRAFT', N'AUTO_APPROVED', N'PENDING_SALES_MGR', N'PENDING_PRICING_AND_EXEC', N'PENDING_PRICING', N'PENDING_EXEC', N'APPROVED', N'REJECTED', N'WON', N'LOST'));
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_slaStatus_check] CHECK ([slaStatus] IN (N'GREEN', N'YELLOW', N'RED'));

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
