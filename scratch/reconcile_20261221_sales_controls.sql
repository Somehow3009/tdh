/*
  Direct reconciliation for DTHPortal. Run only with explicit owner approval
  and after a recent full COPY_ONLY backup with checksums is recorded in msdb.
  RESTORE VERIFYONLY could not be run with the available SQL permissions.

  The migration is recorded as applied, but the schema/data are not fully
  reconciled. This script completes the observed missing DDL/backfill and does
  not modify dbo._prisma_migrations. Do not run migrate resolve again.
*/
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF DB_NAME() <> N'DTHPortal'
    THROW 51000, 'Wrong database. This reviewed operation is limited to DTHPortal.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM msdb.dbo.backupset AS b
    JOIN msdb.dbo.backupmediafamily AS m ON m.media_set_id = b.media_set_id
    WHERE b.database_name = N'DTHPortal'
      AND b.type = 'D'
      AND b.is_copy_only = 1
      AND b.has_backup_checksums = 1
      AND b.backup_finish_date >= DATEADD(HOUR, -24, GETDATE())
      AND m.physical_device_name =
          N'C:\Program Files\Microsoft SQL Server\MSSQL17.MSSQLSERVER\MSSQL\Backup\DTHPortal_20261222_full.bak'
)
    THROW 51010, 'The expected recent full backup with checksums was not found; stop before modifying DTHPortal.', 1;

IF OBJECT_ID(N'dbo._prisma_migrations', N'U') IS NULL
    THROW 51001, 'Prisma migration history table is missing; stop and inspect the database.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM dbo._prisma_migrations
    WHERE migration_name = N'20261221000000_sales_quotation_commercial_controls'
      AND finished_at IS NOT NULL
      AND rolled_back_at IS NULL
)
    THROW 51002, 'Expected migration history is not marked applied; inspect the target before reconciling.', 1;

IF OBJECT_ID(N'dbo.User', N'U') IS NULL
   OR OBJECT_ID(N'dbo.RfqQuotation', N'U') IS NULL
   OR OBJECT_ID(N'dbo.RfqBomItem', N'U') IS NULL
   OR OBJECT_ID(N'dbo.SalesTermsPreset', N'U') IS NULL
   OR OBJECT_ID(N'dbo.RfqDiscountAudit', N'U') IS NULL
    THROW 51003, 'The database does not match the inspected partial-schema baseline.', 1;

IF COL_LENGTH(N'dbo.RfqQuotation', N'internalNotes') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'customerNotes') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'orderDiscountPercent') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'discountReason') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'dealStatus') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'lostReason') IS NULL
   OR COL_LENGTH(N'dbo.RfqQuotation', N'salesTermsPresetId') IS NULL
   OR COL_LENGTH(N'dbo.RfqBomItem', N'internalNotes') IS NULL
   OR COL_LENGTH(N'dbo.RfqBomItem', N'customerNotes') IS NULL
    THROW 51004, 'Expected quotation/BOM columns are missing; review the target schema before proceeding.', 1;

IF EXISTS (
    SELECT 1 FROM dbo.RfqQuotation
    WHERE orderDiscountPercent IS NULL
       OR orderDiscountPercent < 0 OR orderDiscountPercent > 99
       OR (dealStatus IS NOT NULL AND dealStatus NOT IN (N'PENDING', N'WIN', N'LOST'))
)
    THROW 51005, 'Quotation data violates the planned discount/deal-status constraints.', 1;

IF EXISTS (
    SELECT 1 FROM dbo.SalesTermsPreset
    WHERE presetType IS NULL
       OR presetType NOT IN (N'SYSTEM_DEFAULT', N'PERSONAL')
       OR (presetType = N'SYSTEM_DEFAULT' AND ownerUserId IS NOT NULL)
       OR (presetType = N'PERSONAL' AND ownerUserId IS NULL)
       OR deposit1Percent < 0 OR deposit1Percent > 100
       OR deposit2Percent < 0 OR deposit2Percent > 100
       OR deposit3Percent < 0 OR deposit3Percent > 100
       OR quoteValidityDays <= 0
)
    THROW 51006, 'Sales terms data violates the planned preset constraints.', 1;

IF EXISTS (
    SELECT 1 FROM dbo.RfqQuotation
    WHERE approvalStatus = N'LOST'
      AND NULLIF(rejectionReason, N'') IS NULL
      AND NULLIF(lostReason, N'') IS NULL
)
    THROW 51007, 'A LOST quotation has no reason to preserve; review it before backfill.', 1;

IF EXISTS (
    SELECT 1 FROM dbo.RfqQuotation
    WHERE approvalStatus = N'WON'
      AND NULLIF(rejectionReason, N'') IS NOT NULL
)
    THROW 51008, 'A WON quotation has a rejection reason; review it before backfill.', 1;

IF COL_LENGTH(N'dbo.User', N'preferredSalesTermsPresetId') IS NOT NULL
BEGIN
    DECLARE @preferredPresetOrphans int;
    EXEC sys.sp_executesql
        N'SELECT @orphanCount = COUNT(*)
          FROM dbo.[User] AS u
          LEFT JOIN dbo.SalesTermsPreset AS p ON p.id = u.preferredSalesTermsPresetId
          WHERE u.preferredSalesTermsPresetId IS NOT NULL AND p.id IS NULL;',
        N'@orphanCount int OUTPUT',
        @orphanCount = @preferredPresetOrphans OUTPUT;

    IF @preferredPresetOrphans > 0
        THROW 51009, 'User preferred-preset values contain an orphan; review before adding the foreign key.', 1;
END;

BEGIN TRY
    BEGIN TRANSACTION;

    IF COL_LENGTH(N'dbo.User', N'preferredSalesTermsPresetId') IS NULL
        EXEC(N'ALTER TABLE dbo.[User] ADD preferredSalesTermsPresetId BIGINT NULL;');

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.SalesTermsPreset')
          AND name = N'SalesTermsPreset_ownerUserId_presetType_updatedAt_idx'
    )
        CREATE NONCLUSTERED INDEX SalesTermsPreset_ownerUserId_presetType_updatedAt_idx
            ON dbo.SalesTermsPreset(ownerUserId, presetType, updatedAt);

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.RfqDiscountAudit')
          AND name = N'RfqDiscountAudit_quotationId_createdAt_idx'
    )
        CREATE NONCLUSTERED INDEX RfqDiscountAudit_quotationId_createdAt_idx
            ON dbo.RfqDiscountAudit(quotationId, createdAt);

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'SalesTermsPreset_ownerUserId_fkey')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_ownerUserId_fkey
            FOREIGN KEY (ownerUserId) REFERENCES dbo.[User](id) ON DELETE NO ACTION ON UPDATE NO ACTION;

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'User_preferredSalesTermsPresetId_fkey')
        EXEC(N'ALTER TABLE dbo.[User] WITH CHECK
            ADD CONSTRAINT User_preferredSalesTermsPresetId_fkey
            FOREIGN KEY (preferredSalesTermsPresetId) REFERENCES dbo.SalesTermsPreset(id) ON DELETE NO ACTION ON UPDATE NO ACTION;');

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'RfqQuotation_salesTermsPresetId_fkey')
        ALTER TABLE dbo.RfqQuotation WITH CHECK
            ADD CONSTRAINT RfqQuotation_salesTermsPresetId_fkey
            FOREIGN KEY (salesTermsPresetId) REFERENCES dbo.SalesTermsPreset(id) ON DELETE NO ACTION ON UPDATE NO ACTION;

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'RfqDiscountAudit_quotationId_fkey')
        ALTER TABLE dbo.RfqDiscountAudit WITH CHECK
            ADD CONSTRAINT RfqDiscountAudit_quotationId_fkey
            FOREIGN KEY (quotationId) REFERENCES dbo.RfqQuotation(id) ON DELETE CASCADE ON UPDATE NO ACTION;

    IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'RfqDiscountAudit_actorUserId_fkey')
        ALTER TABLE dbo.RfqDiscountAudit WITH CHECK
            ADD CONSTRAINT RfqDiscountAudit_actorUserId_fkey
            FOREIGN KEY (actorUserId) REFERENCES dbo.[User](id) ON DELETE NO ACTION ON UPDATE NO ACTION;

    DECLARE @terminalRowsUpdated int = 0;
    DECLARE @pendingRowsUpdated int = 0;

    UPDATE dbo.RfqQuotation
    SET dealStatus = CASE WHEN approvalStatus = N'WON' THEN N'WIN' ELSE N'LOST' END,
        lostReason = CASE
            WHEN approvalStatus = N'LOST' THEN COALESCE(NULLIF(rejectionReason, N''), lostReason)
            ELSE NULL
        END,
        rejectionReason = NULL,
        approvalStatus = N'APPROVED'
    WHERE approvalStatus IN (N'WON', N'LOST');
    SET @terminalRowsUpdated = @@ROWCOUNT;

    UPDATE dbo.RfqQuotation
    SET dealStatus = N'PENDING'
    WHERE dealStatus IS NULL
      AND approvalStatus IN (N'AUTO_APPROVED', N'APPROVED');
    SET @pendingRowsUpdated = @@ROWCOUNT;

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'RfqQuotation_orderDiscountPercent_ck')
        ALTER TABLE dbo.RfqQuotation WITH CHECK
            ADD CONSTRAINT RfqQuotation_orderDiscountPercent_ck
            CHECK (orderDiscountPercent >= 0 AND orderDiscountPercent <= 99);

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'RfqQuotation_dealStatus_ck')
        ALTER TABLE dbo.RfqQuotation WITH CHECK
            ADD CONSTRAINT RfqQuotation_dealStatus_ck
            CHECK (dealStatus IS NULL OR dealStatus IN (N'PENDING', N'WIN', N'LOST'));

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_presetType_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_presetType_ck
            CHECK (presetType IN (N'SYSTEM_DEFAULT', N'PERSONAL'));

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_owner_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_owner_ck
            CHECK (
                (presetType = N'SYSTEM_DEFAULT' AND ownerUserId IS NULL)
                OR (presetType = N'PERSONAL' AND ownerUserId IS NOT NULL)
            );

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_deposit1Percent_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_deposit1Percent_ck
            CHECK (deposit1Percent IS NULL OR (deposit1Percent >= 0 AND deposit1Percent <= 100));

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_deposit2Percent_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_deposit2Percent_ck
            CHECK (deposit2Percent IS NULL OR (deposit2Percent >= 0 AND deposit2Percent <= 100));

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_deposit3Percent_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_deposit3Percent_ck
            CHECK (deposit3Percent IS NULL OR (deposit3Percent >= 0 AND deposit3Percent <= 100));

    IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'SalesTermsPreset_quoteValidityDays_ck')
        ALTER TABLE dbo.SalesTermsPreset WITH CHECK
            ADD CONSTRAINT SalesTermsPreset_quoteValidityDays_ck
            CHECK (quoteValidityDays IS NULL OR quoteValidityDays > 0);

    ALTER TABLE dbo.[User] WITH CHECK CHECK CONSTRAINT User_preferredSalesTermsPresetId_fkey;
    ALTER TABLE dbo.RfqQuotation WITH CHECK CHECK CONSTRAINT RfqQuotation_salesTermsPresetId_fkey;
    ALTER TABLE dbo.RfqDiscountAudit WITH CHECK CHECK CONSTRAINT RfqDiscountAudit_quotationId_fkey;
    ALTER TABLE dbo.RfqDiscountAudit WITH CHECK CHECK CONSTRAINT RfqDiscountAudit_actorUserId_fkey;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_ownerUserId_fkey;
    ALTER TABLE dbo.RfqQuotation WITH CHECK CHECK CONSTRAINT RfqQuotation_orderDiscountPercent_ck;
    ALTER TABLE dbo.RfqQuotation WITH CHECK CHECK CONSTRAINT RfqQuotation_dealStatus_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_presetType_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_owner_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_deposit1Percent_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_deposit2Percent_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_deposit3Percent_ck;
    ALTER TABLE dbo.SalesTermsPreset WITH CHECK CHECK CONSTRAINT SalesTermsPreset_quoteValidityDays_ck;

    COMMIT TRANSACTION;

    PRINT CONCAT(N'Reconcile completed. Terminal rows updated: ', @terminalRowsUpdated,
                 N'; approved rows marked PENDING: ', @pendingRowsUpdated, N'.');
    PRINT N'DTHPortal reconciliation committed. The migration is already marked applied; do not resolve it again.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
