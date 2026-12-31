BEGIN TRY
BEGIN TRAN;

CREATE TABLE [dbo].[ProductSpecification] (
    [id] bigint NOT NULL IDENTITY(1,1),
    [productCode] nvarchar(100) NOT NULL,
    [productCategory] nvarchar(100) NOT NULL,
    [productName] nvarchar(500) NOT NULL,
    [structureType] nvarchar(100) NULL,
    [woodSpecies] nvarchar(500) NULL,
    [thicknessMm] float NULL,
    [finishedWidthMm] float NULL,
    [overallWidthMm] float NULL,
    [lengthMm] float NULL,
    [lengthSpecification] nvarchar(250) NOT NULL,
    [lengthOptionsJson] nvarchar(max) NOT NULL,
    [finishLayer] nvarchar(500) NULL,
    [treatment] nvarchar(500) NULL,
    [treatmentOptionsJson] nvarchar(max) NOT NULL,
    [surfaceOptionsJson] nvarchar(max) NOT NULL,
    [application] nvarchar(500) NULL,
    [imageCode] nvarchar(100) NULL,
    [sourceWorkbook] nvarchar(255) NOT NULL,
    [sourceWorkbookSha256] nvarchar(64) NOT NULL,
    [sourceWorksheet] nvarchar(255) NOT NULL,
    [sourceRow] int NOT NULL,
    [specificationVersion] nvarchar(80) NOT NULL,
    [status] nvarchar(32) NOT NULL CONSTRAINT [ProductSpecification_status_df] DEFAULT (N'ACTIVE'),
    [isActive] bit NOT NULL CONSTRAINT [ProductSpecification_isActive_df] DEFAULT (1),
    [createdAt] datetime2 NOT NULL CONSTRAINT [ProductSpecification_createdAt_df] DEFAULT (SYSUTCDATETIME()),
    [updatedAt] datetime2 NOT NULL,
    CONSTRAINT [ProductSpecification_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ProductSpecification_source_version_key]
        UNIQUE ([sourceWorkbook], [sourceWorksheet], [sourceRow], [specificationVersion]),
    CONSTRAINT [ProductSpecification_status_check]
        CHECK ([status] IN (N'DRAFT', N'ACTIVE', N'ARCHIVED')),
    CONSTRAINT [ProductSpecification_lengthOptionsJson_check]
        CHECK (ISJSON([lengthOptionsJson]) = 1),
    CONSTRAINT [ProductSpecification_treatmentOptionsJson_check]
        CHECK (ISJSON([treatmentOptionsJson]) = 1),
    CONSTRAINT [ProductSpecification_surfaceOptionsJson_check]
        CHECK (ISJSON([surfaceOptionsJson]) = 1)
);

CREATE INDEX [ProductSpecification_productCode_category_status_active_idx]
    ON [dbo].[ProductSpecification] ([productCode], [productCategory], [status], [isActive]);
CREATE INDEX [ProductSpecification_version_active_status_idx]
    ON [dbo].[ProductSpecification] ([specificationVersion], [isActive], [status]);

CREATE TABLE [dbo].[ProductSpecificationCostingProfile] (
    [id] bigint NOT NULL IDENTITY(1,1),
    [productSpecificationId] bigint NOT NULL,
    [productCostingProfileId] bigint NOT NULL,
    [mappedLengthMm] int NOT NULL,
    [finishingOption] nvarchar(24) NOT NULL,
    [effectiveVersion] nvarchar(50) NOT NULL,
    [lengthMatchPolicy] nvarchar(40) NOT NULL CONSTRAINT [ProductSpecificationCostingProfile_lengthMatchPolicy_df] DEFAULT (N'EXACT'),
    [status] nvarchar(32) NOT NULL CONSTRAINT [ProductSpecificationCostingProfile_status_df] DEFAULT (N'ACTIVE'),
    [isActive] bit NOT NULL CONSTRAINT [ProductSpecificationCostingProfile_isActive_df] DEFAULT (1),
    [createdAt] datetime2 NOT NULL CONSTRAINT [ProductSpecificationCostingProfile_createdAt_df] DEFAULT (SYSUTCDATETIME()),
    [updatedAt] datetime2 NOT NULL,
    CONSTRAINT [ProductSpecificationCostingProfile_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ProductSpecificationCostingProfile_specification_fkey]
        FOREIGN KEY ([productSpecificationId]) REFERENCES [dbo].[ProductSpecification]([id])
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT [ProductSpecificationCostingProfile_costingProfile_fkey]
        FOREIGN KEY ([productCostingProfileId]) REFERENCES [dbo].[ProductCostingProfile]([id])
        ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT [ProductSpecificationCostingProfile_mapping_key]
        UNIQUE ([productSpecificationId], [mappedLengthMm], [finishingOption], [effectiveVersion], [productCostingProfileId]),
    CONSTRAINT [ProductSpecificationCostingProfile_length_check]
        CHECK ([mappedLengthMm] > 0),
    CONSTRAINT [ProductSpecificationCostingProfile_finishingOption_check]
        CHECK ([finishingOption] IN (N'UNFINISHED', N'FINISHED')),
    CONSTRAINT [ProductSpecificationCostingProfile_lengthMatchPolicy_check]
        CHECK ([lengthMatchPolicy] IN (N'EXACT', N'APPROVED_LENGTH_INDEPENDENT')),
    CONSTRAINT [ProductSpecificationCostingProfile_status_check]
        CHECK ([status] IN (N'DRAFT', N'ACTIVE', N'ARCHIVED'))
);

CREATE INDEX [ProductSpecificationCostingProfile_selection_idx]
    ON [dbo].[ProductSpecificationCostingProfile]
       ([productSpecificationId], [status], [isActive], [finishingOption], [mappedLengthMm]);
CREATE INDEX [ProductSpecificationCostingProfile_costingProfile_idx]
    ON [dbo].[ProductSpecificationCostingProfile]
       ([productCostingProfileId], [status], [isActive]);

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH
