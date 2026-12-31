BEGIN TRY
    BEGIN TRAN;

    IF EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE name = N'RfqQuotation_orderDiscountPercent_ck'
          AND parent_object_id = OBJECT_ID(N'dbo.RfqQuotation', N'U')
    )
        ALTER TABLE [dbo].[RfqQuotation]
            DROP CONSTRAINT [RfqQuotation_orderDiscountPercent_ck];

    ALTER TABLE [dbo].[RfqQuotation]
        ADD CONSTRAINT [RfqQuotation_orderDiscountPercent_ck]
        CHECK ([orderDiscountPercent] < 100);

    COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRAN;
    THROW;
END CATCH;
