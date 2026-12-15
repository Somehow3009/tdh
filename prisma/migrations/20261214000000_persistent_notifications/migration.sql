BEGIN TRY
BEGIN TRAN;

CREATE TABLE [dbo].[RfqNotification] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [recipientUserId] BIGINT NOT NULL,
    [rfqId] BIGINT NULL,
    [eventKey] NVARCHAR(200) NOT NULL,
    [title] NVARCHAR(255) NOT NULL,
    [message] NVARCHAR(MAX) NOT NULL,
    [severity] NVARCHAR(16) NOT NULL,
    [priority] BIT NOT NULL CONSTRAINT [RfqNotification_priority_df] DEFAULT 0,
    [action] NVARCHAR(16) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RfqNotification_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [readAt] DATETIME2 NULL,
    [resolvedAt] DATETIME2 NULL,
    CONSTRAINT [RfqNotification_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE UNIQUE NONCLUSTERED INDEX [RfqNotification_recipientUserId_eventKey_key]
    ON [dbo].[RfqNotification]([recipientUserId], [eventKey]);

CREATE NONCLUSTERED INDEX [RfqNotification_recipientUserId_createdAt_id_idx]
    ON [dbo].[RfqNotification]([recipientUserId], [createdAt], [id]);

CREATE NONCLUSTERED INDEX [RfqNotification_recipientUserId_readAt_resolvedAt_idx]
    ON [dbo].[RfqNotification]([recipientUserId], [readAt], [resolvedAt]);

ALTER TABLE [dbo].[RfqNotification]
    ADD CONSTRAINT [RfqNotification_recipientUserId_fkey]
    FOREIGN KEY ([recipientUserId]) REFERENCES [dbo].[User]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[RfqNotification]
    ADD CONSTRAINT [RfqNotification_rfqId_fkey]
    FOREIGN KEY ([rfqId]) REFERENCES [dbo].[RfqQuotation]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
