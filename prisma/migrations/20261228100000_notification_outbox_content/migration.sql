BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH(N'dbo.NotificationEmailOutbox', N'subject') IS NULL
    ALTER TABLE [dbo].[NotificationEmailOutbox] ADD [subject] nvarchar(180) NULL;
IF COL_LENGTH(N'dbo.NotificationEmailOutbox', N'bodyHtml') IS NULL
    ALTER TABLE [dbo].[NotificationEmailOutbox] ADD [bodyHtml] nvarchar(max) NULL;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
