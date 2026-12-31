BEGIN TRY
BEGIN TRAN;

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'User_positionLevel_check' AND parent_object_id = OBJECT_ID(N'dbo.User')
)
    ALTER TABLE [dbo].[User] DROP CONSTRAINT [User_positionLevel_check];

ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_positionLevel_check]
    CHECK ([positionLevel] IN (
        N'MANAGER', N'STAFF',
        N'LEVEL_1', N'LEVEL_2', N'LEVEL_3'
    ));

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
