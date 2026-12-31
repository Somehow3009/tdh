BEGIN TRY
BEGIN TRAN;

ALTER TABLE [dbo].[User] ADD [deletedAt] datetime2;
ALTER TABLE [dbo].[User] ADD [deletedById] bigint;

ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_deletedById_fkey]
    FOREIGN KEY ([deletedById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE [dbo].[UserAccountAudit] (
    [id] bigint NOT NULL IDENTITY(1,1),
    [targetUserId] bigint NOT NULL,
    [actorUserId] bigint NOT NULL,
    [action] nvarchar(32) NOT NULL,
    [oldValuesJson] nvarchar(max),
    [newValuesJson] nvarchar(max) NOT NULL,
    [reason] nvarchar(500),
    [createdAt] datetime2 NOT NULL CONSTRAINT [UserAccountAudit_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [UserAccountAudit_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UserAccountAudit_targetUserId_fkey]
        FOREIGN KEY ([targetUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT [UserAccountAudit_actorUserId_fkey]
        FOREIGN KEY ([actorUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
);

CREATE INDEX [UserAccountAudit_targetUserId_createdAt_idx]
    ON [dbo].[UserAccountAudit]([targetUserId], [createdAt]);
CREATE INDEX [UserAccountAudit_actorUserId_createdAt_idx]
    ON [dbo].[UserAccountAudit]([actorUserId], [createdAt]);

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
