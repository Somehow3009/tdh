BEGIN TRY
BEGIN TRAN;

CREATE TABLE [dbo].[ProductCostingProfileAudit] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [profileId] BIGINT NOT NULL,
    [profileCode] NVARCHAR(100) NOT NULL,
    [profileVersion] NVARCHAR(50) NOT NULL,
    [action] NVARCHAR(16) NOT NULL,
    [sourceWorkbook] NVARCHAR(255) NOT NULL,
    [sourceWorksheet] NVARCHAR(255) NOT NULL,
    [sourceRow] INT NOT NULL,
    [importBatchId] NVARCHAR(36) NOT NULL,
    [backupReference] NVARCHAR(255) NOT NULL,
    [oldValuesJson] NVARCHAR(MAX) NULL,
    [newValuesJson] NVARCHAR(MAX) NOT NULL,
    [changedByUserId] BIGINT NOT NULL,
    [technicalApproverUserId] BIGINT NOT NULL,
    [pricingApproverUserId] BIGINT NOT NULL,
    [changedAt] DATETIME2 NOT NULL CONSTRAINT [ProductCostingProfileAudit_changedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ProductCostingProfileAudit_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [ProductCostingProfileAudit_profileCode_profileVersion_changedAt_idx]
    ON [dbo].[ProductCostingProfileAudit]([profileCode], [profileVersion], [changedAt]);

CREATE NONCLUSTERED INDEX [ProductCostingProfileAudit_importBatchId_idx]
    ON [dbo].[ProductCostingProfileAudit]([importBatchId]);

ALTER TABLE [dbo].[ProductCostingProfileAudit]
    ADD CONSTRAINT [ProductCostingProfileAudit_profileId_fkey]
    FOREIGN KEY ([profileId]) REFERENCES [dbo].[ProductCostingProfile]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[ProductCostingProfileAudit]
    ADD CONSTRAINT [ProductCostingProfileAudit_changedByUserId_fkey]
    FOREIGN KEY ([changedByUserId]) REFERENCES [dbo].[User]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[ProductCostingProfileAudit]
    ADD CONSTRAINT [ProductCostingProfileAudit_technicalApproverUserId_fkey]
    FOREIGN KEY ([technicalApproverUserId]) REFERENCES [dbo].[User]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[ProductCostingProfileAudit]
    ADD CONSTRAINT [ProductCostingProfileAudit_pricingApproverUserId_fkey]
    FOREIGN KEY ([pricingApproverUserId]) REFERENCES [dbo].[User]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
