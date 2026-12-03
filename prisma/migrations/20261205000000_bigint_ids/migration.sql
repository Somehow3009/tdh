BEGIN TRY

BEGIN TRAN;

-- DropForeignKey
ALTER TABLE [dbo].[PriceBank] DROP CONSTRAINT [PriceBank_approvedById_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[PriceBank] DROP CONSTRAINT [PriceBank_createdById_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[PriceHistory] DROP CONSTRAINT [PriceHistory_changedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[PriceHistory] DROP CONSTRAINT [PriceHistory_priceBankId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqBomItem] DROP CONSTRAINT [RfqBomItem_rfqQuotationId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqBomItem] DROP CONSTRAINT [RfqBomItem_updatedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqCostBreakdown] DROP CONSTRAINT [RfqCostBreakdown_rfqQuotationId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_assignedManagerId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_costingProfileId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_createdByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_executiveApprovedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_lockedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_pricingApprovedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqStatusLog] DROP CONSTRAINT [RfqStatusLog_rfqId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqVersionHistory] DROP CONSTRAINT [RfqVersionHistory_changedByUserId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[RfqVersionHistory] DROP CONSTRAINT [RfqVersionHistory_quotationId_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[TechnicalNorm] DROP CONSTRAINT [TechnicalNorm_approvedById_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[TechnicalNorm] DROP CONSTRAINT [TechnicalNorm_createdById_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[User] DROP CONSTRAINT [User_lastPasswordResetById_fkey];

-- DropForeignKey
ALTER TABLE [dbo].[User] DROP CONSTRAINT [User_managerId_fkey];

-- DropIndex
DROP INDEX [PriceHistory_priceBankId_changedAt_idx] ON [dbo].[PriceHistory];

-- DropIndex
DROP INDEX [RfqBomItem_rfqQuotationId_costCategory_idx] ON [dbo].[RfqBomItem];

-- DropIndex
ALTER TABLE [dbo].[RfqCostBreakdown] DROP CONSTRAINT [RfqCostBreakdown_rfqQuotationId_key];

-- DropIndex
DROP INDEX [RfqStatusLog_rfqId_entryTime_idx] ON [dbo].[RfqStatusLog];

-- DropIndex
ALTER TABLE [dbo].[RfqVersionHistory] DROP CONSTRAINT [RfqVersionHistory_quotationId_version_key];

-- AlterTable
ALTER TABLE [dbo].[PriceBank] DROP CONSTRAINT [PriceBank_pkey];
ALTER TABLE [dbo].[PriceBank] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[PriceBank] ALTER COLUMN [createdById] BIGINT NULL;
ALTER TABLE [dbo].[PriceBank] ALTER COLUMN [approvedById] BIGINT NULL;
ALTER TABLE [dbo].[PriceBank] ADD CONSTRAINT PriceBank_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[PriceHistory] DROP CONSTRAINT [PriceHistory_pkey];
ALTER TABLE [dbo].[PriceHistory] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[PriceHistory] ALTER COLUMN [priceBankId] BIGINT NOT NULL;
ALTER TABLE [dbo].[PriceHistory] ALTER COLUMN [changedByUserId] BIGINT NOT NULL;
ALTER TABLE [dbo].[PriceHistory] ADD CONSTRAINT PriceHistory_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[ProductCostingProfile] DROP CONSTRAINT [ProductCostingProfile_pkey];
ALTER TABLE [dbo].[ProductCostingProfile] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[ProductCostingProfile] ADD CONSTRAINT ProductCostingProfile_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[RfqBomItem] DROP CONSTRAINT [RfqBomItem_pkey];
ALTER TABLE [dbo].[RfqBomItem] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqBomItem] ALTER COLUMN [rfqQuotationId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqBomItem] ALTER COLUMN [updatedByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqBomItem] ADD CONSTRAINT RfqBomItem_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[RfqCostBreakdown] DROP CONSTRAINT [RfqCostBreakdown_pkey];
ALTER TABLE [dbo].[RfqCostBreakdown] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqCostBreakdown] ALTER COLUMN [rfqQuotationId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqCostBreakdown] ADD CONSTRAINT RfqCostBreakdown_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[RfqQuotation] DROP CONSTRAINT [RfqQuotation_pkey];
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [costingProfileId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [createdByUserId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [assignedManagerId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [pricingApprovedByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [executiveApprovedByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [lockedByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ALTER COLUMN [priorityByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT RfqQuotation_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[RfqStatusLog] DROP CONSTRAINT [RfqStatusLog_pkey];
ALTER TABLE [dbo].[RfqStatusLog] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqStatusLog] ALTER COLUMN [rfqId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqStatusLog] ALTER COLUMN [actionByUserId] BIGINT NULL;
ALTER TABLE [dbo].[RfqStatusLog] ADD CONSTRAINT RfqStatusLog_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[RfqVersionHistory] DROP CONSTRAINT [RfqVersionHistory_pkey];
ALTER TABLE [dbo].[RfqVersionHistory] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqVersionHistory] ALTER COLUMN [quotationId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqVersionHistory] ALTER COLUMN [changedByUserId] BIGINT NOT NULL;
ALTER TABLE [dbo].[RfqVersionHistory] ADD CONSTRAINT RfqVersionHistory_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[TechnicalNorm] DROP CONSTRAINT [TechnicalNorm_pkey];
ALTER TABLE [dbo].[TechnicalNorm] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[TechnicalNorm] ALTER COLUMN [createdById] BIGINT NULL;
ALTER TABLE [dbo].[TechnicalNorm] ALTER COLUMN [approvedById] BIGINT NULL;
ALTER TABLE [dbo].[TechnicalNorm] ADD CONSTRAINT TechnicalNorm_pkey PRIMARY KEY CLUSTERED ([id]);

-- AlterTable
ALTER TABLE [dbo].[User] DROP CONSTRAINT [User_pkey];
ALTER TABLE [dbo].[User] ALTER COLUMN [id] BIGINT NOT NULL;
ALTER TABLE [dbo].[User] ALTER COLUMN [managerId] BIGINT NULL;
ALTER TABLE [dbo].[User] ALTER COLUMN [lastPasswordResetById] BIGINT NULL;
ALTER TABLE [dbo].[User] ADD CONSTRAINT User_pkey PRIMARY KEY CLUSTERED ([id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PriceHistory_priceBankId_changedAt_idx] ON [dbo].[PriceHistory]([priceBankId], [changedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqStatusLog_rfqId_entryTime_idx] ON [dbo].[RfqStatusLog]([rfqId], [entryTime]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RfqBomItem_rfqQuotationId_costCategory_idx] ON [dbo].[RfqBomItem]([rfqQuotationId], [costCategory]);

-- CreateIndex
ALTER TABLE [dbo].[RfqCostBreakdown] ADD CONSTRAINT [RfqCostBreakdown_rfqQuotationId_key] UNIQUE NONCLUSTERED ([rfqQuotationId]);

-- CreateIndex
ALTER TABLE [dbo].[RfqVersionHistory] ADD CONSTRAINT [RfqVersionHistory_quotationId_version_key] UNIQUE NONCLUSTERED ([quotationId], [version]);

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

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
