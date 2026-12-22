BEGIN TRY
BEGIN TRAN;

ALTER TABLE [dbo].[RfqQuotation] ADD
    [internalNotes] NVARCHAR(1000) NULL,
    [customerNotes] NVARCHAR(500) NULL,
    [orderDiscountPercent] FLOAT NOT NULL CONSTRAINT [RfqQuotation_orderDiscountPercent_df] DEFAULT 0,
    [discountReason] NVARCHAR(500) NULL,
    [dealStatus] NVARCHAR(16) NULL,
    [lostReason] NVARCHAR(500) NULL,
    [salesTermsPresetId] BIGINT NULL;

ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_orderDiscountPercent_ck]
    CHECK ([orderDiscountPercent] >= 0 AND [orderDiscountPercent] <= 99);
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_dealStatus_ck]
    CHECK ([dealStatus] IS NULL OR [dealStatus] IN ('PENDING', 'WIN', 'LOST'));

ALTER TABLE [dbo].[RfqBomItem] ADD
    [internalNotes] NVARCHAR(1000) NULL,
    [customerNotes] NVARCHAR(500) NULL;

CREATE TABLE [dbo].[SalesTermsPreset] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [ownerUserId] BIGINT NULL,
    [presetType] NVARCHAR(32) NOT NULL CONSTRAINT [SalesTermsPreset_presetType_df] DEFAULT 'PERSONAL',
    [name] NVARCHAR(100) NOT NULL,
    [transportTerms] NVARCHAR(MAX) NULL,
    [progressTerms] NVARCHAR(MAX) NULL,
    [paymentTerms] NVARCHAR(MAX) NULL,
    [deposit1Percent] FLOAT NULL,
    [deposit2Percent] FLOAT NULL,
    [deposit3Percent] FLOAT NULL,
    [quoteValidityDays] INT NULL,
    [advanceGuaranteeTerms] NVARCHAR(MAX) NULL,
    [otherTermsJson] NVARCHAR(MAX) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalesTermsPreset_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [SalesTermsPreset_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [SalesTermsPreset_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [SalesTermsPreset_presetType_ck] CHECK ([presetType] IN ('SYSTEM_DEFAULT', 'PERSONAL')),
    CONSTRAINT [SalesTermsPreset_owner_ck] CHECK (
        ([presetType] = 'SYSTEM_DEFAULT' AND [ownerUserId] IS NULL)
        OR ([presetType] = 'PERSONAL' AND [ownerUserId] IS NOT NULL)
    ),
    CONSTRAINT [SalesTermsPreset_deposit1Percent_ck] CHECK ([deposit1Percent] IS NULL OR ([deposit1Percent] >= 0 AND [deposit1Percent] <= 100)),
    CONSTRAINT [SalesTermsPreset_deposit2Percent_ck] CHECK ([deposit2Percent] IS NULL OR ([deposit2Percent] >= 0 AND [deposit2Percent] <= 100)),
    CONSTRAINT [SalesTermsPreset_deposit3Percent_ck] CHECK ([deposit3Percent] IS NULL OR ([deposit3Percent] >= 0 AND [deposit3Percent] <= 100)),
    CONSTRAINT [SalesTermsPreset_quoteValidityDays_ck] CHECK ([quoteValidityDays] IS NULL OR [quoteValidityDays] > 0)
);

CREATE NONCLUSTERED INDEX [SalesTermsPreset_ownerUserId_presetType_updatedAt_idx]
    ON [dbo].[SalesTermsPreset]([ownerUserId], [presetType], [updatedAt]);

ALTER TABLE [dbo].[SalesTermsPreset] ADD CONSTRAINT [SalesTermsPreset_ownerUserId_fkey]
    FOREIGN KEY ([ownerUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[User] ADD [preferredSalesTermsPresetId] BIGINT NULL;
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_preferredSalesTermsPresetId_fkey]
    FOREIGN KEY ([preferredSalesTermsPresetId]) REFERENCES [dbo].[SalesTermsPreset]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[RfqQuotation] ADD CONSTRAINT [RfqQuotation_salesTermsPresetId_fkey]
    FOREIGN KEY ([salesTermsPresetId]) REFERENCES [dbo].[SalesTermsPreset]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE [dbo].[RfqDiscountAudit] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [quotationId] BIGINT NOT NULL,
    [actorUserId] BIGINT NOT NULL,
    [actorRole] NVARCHAR(32) NOT NULL,
    [action] NVARCHAR(32) NOT NULL,
    [discountsJson] NVARCHAR(MAX) NOT NULL,
    [discountReason] NVARCHAR(500) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RfqDiscountAudit_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RfqDiscountAudit_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [RfqDiscountAudit_quotationId_createdAt_idx]
    ON [dbo].[RfqDiscountAudit]([quotationId], [createdAt]);

ALTER TABLE [dbo].[RfqDiscountAudit] ADD CONSTRAINT [RfqDiscountAudit_quotationId_fkey]
    FOREIGN KEY ([quotationId]) REFERENCES [dbo].[RfqQuotation]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[RfqDiscountAudit] ADD CONSTRAINT [RfqDiscountAudit_actorUserId_fkey]
    FOREIGN KEY ([actorUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

UPDATE [dbo].[RfqQuotation]
SET [dealStatus] = CASE WHEN [approvalStatus] = 'WON' THEN 'WIN' ELSE 'LOST' END,
    [lostReason] = CASE WHEN [approvalStatus] = 'LOST' THEN NULLIF([rejectionReason], '') ELSE NULL END,
    [rejectionReason] = NULL,
    [approvalStatus] = 'APPROVED'
WHERE [approvalStatus] IN ('WON', 'LOST');

UPDATE [dbo].[RfqQuotation]
SET [dealStatus] = 'PENDING'
WHERE [dealStatus] IS NULL AND [approvalStatus] IN ('AUTO_APPROVED', 'APPROVED');

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
