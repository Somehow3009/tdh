BEGIN TRY
BEGIN TRAN;

ALTER TABLE [dbo].[RfqNotification] ADD [createdByUserId] BIGINT NULL;
CREATE NONCLUSTERED INDEX [RfqNotification_createdByUserId_idx]
    ON [dbo].[RfqNotification]([createdByUserId]);
ALTER TABLE [dbo].[RfqNotification]
    ADD CONSTRAINT [RfqNotification_createdByUserId_fkey]
    FOREIGN KEY ([createdByUserId]) REFERENCES [dbo].[User]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE [dbo].[NotificationEmailOutbox] (
    [id] BIGINT IDENTITY(1,1) NOT NULL,
    [notificationId] BIGINT NOT NULL,
    [recipientEmail] NVARCHAR(320) NOT NULL,
    [eventKey] NVARCHAR(200) NOT NULL,
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [NotificationEmailOutbox_status_df] DEFAULT 'PENDING',
    [attemptCount] INT NOT NULL CONSTRAINT [NotificationEmailOutbox_attemptCount_df] DEFAULT 0,
    [nextAttemptAt] DATETIME2 NOT NULL CONSTRAINT [NotificationEmailOutbox_nextAttemptAt_df] DEFAULT CURRENT_TIMESTAMP,
    [lockedUntil] DATETIME2 NULL,
    [sentAt] DATETIME2 NULL,
    [lastErrorCode] NVARCHAR(100) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [NotificationEmailOutbox_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [NotificationEmailOutbox_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [NotificationEmailOutbox_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [NotificationEmailOutbox_status_ck] CHECK ([status] IN ('PENDING', 'SENDING', 'RETRY', 'SENT')),
    CONSTRAINT [NotificationEmailOutbox_attemptCount_ck] CHECK ([attemptCount] >= 0)
);

CREATE UNIQUE NONCLUSTERED INDEX [NotificationEmailOutbox_notificationId_key]
    ON [dbo].[NotificationEmailOutbox]([notificationId]);
CREATE UNIQUE NONCLUSTERED INDEX [NotificationEmailOutbox_eventKey_key]
    ON [dbo].[NotificationEmailOutbox]([eventKey]);
CREATE NONCLUSTERED INDEX [NotificationEmailOutbox_status_nextAttemptAt_idx]
    ON [dbo].[NotificationEmailOutbox]([status], [nextAttemptAt]);
CREATE NONCLUSTERED INDEX [NotificationEmailOutbox_status_lockedUntil_idx]
    ON [dbo].[NotificationEmailOutbox]([status], [lockedUntil]);

ALTER TABLE [dbo].[NotificationEmailOutbox]
    ADD CONSTRAINT [NotificationEmailOutbox_notificationId_fkey]
    FOREIGN KEY ([notificationId]) REFERENCES [dbo].[RfqNotification]([id])
    ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
