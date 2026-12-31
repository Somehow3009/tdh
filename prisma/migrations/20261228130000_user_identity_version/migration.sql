BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH(N'dbo.User', N'identityVersion') IS NULL
    ALTER TABLE [dbo].[User] ADD [identityVersion] int NOT NULL CONSTRAINT [User_identityVersion_df] DEFAULT 0;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'User_recipientEmail_key' AND object_id = OBJECT_ID(N'dbo.User')
)
    CREATE UNIQUE NONCLUSTERED INDEX [User_recipientEmail_key]
    ON [dbo].[User]([recipientEmail])
    WHERE [recipientEmail] IS NOT NULL;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
