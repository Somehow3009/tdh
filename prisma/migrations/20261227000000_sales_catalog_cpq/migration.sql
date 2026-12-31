BEGIN TRY
BEGIN TRAN;

IF COL_LENGTH(N'dbo.ProductCostingProfile', N'supportedUnitsJson') IS NULL
BEGIN
    ALTER TABLE [dbo].[ProductCostingProfile]
        ADD [supportedUnitsJson] nvarchar(500) NULL
        CONSTRAINT [ProductCostingProfile_supportedUnitsJson_df]
        DEFAULT (N'["m2", "m3", "m_dai", "thanh"]');

    EXEC(N'UPDATE [dbo].[ProductCostingProfile]
        SET [supportedUnitsJson] = N''["m2", "m3", "m_dai", "thanh"]''
        WHERE [supportedUnitsJson] IS NULL');
END;

IF COL_LENGTH(N'dbo.TechnicalNorm', N'minLengthMm') IS NULL
    ALTER TABLE [dbo].[TechnicalNorm] ADD [minLengthMm] int NULL;
IF COL_LENGTH(N'dbo.TechnicalNorm', N'maxLengthMm') IS NULL
    ALTER TABLE [dbo].[TechnicalNorm] ADD [maxLengthMm] int NULL;
IF COL_LENGTH(N'dbo.TechnicalNorm', N'extraYieldFactor') IS NULL
    ALTER TABLE [dbo].[TechnicalNorm] ADD [extraYieldFactor] float NULL;

IF COL_LENGTH(N'dbo.RfqQuotation', N'salesSku') IS NULL
    ALTER TABLE [dbo].[RfqQuotation] ADD [salesSku] nvarchar(100) NULL;
IF COL_LENGTH(N'dbo.RfqQuotation', N'surfaceFinishCode') IS NULL
    ALTER TABLE [dbo].[RfqQuotation] ADD [surfaceFinishCode] nvarchar(100) NULL;

IF OBJECT_ID(N'dbo.SalesProductCatalog', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[SalesProductCatalog] (
        [id] bigint NOT NULL IDENTITY(1,1),
        [salesSku] nvarchar(100) NOT NULL,
        [productName] nvarchar(500) NOT NULL,
        [category] nvarchar(50) NOT NULL,
        [defaultCostingProfileId] bigint NULL,
        [supportedUnitsJson] nvarchar(500) NULL
            CONSTRAINT [SalesProductCatalog_supportedUnitsJson_df]
            DEFAULT (N'["m2", "m3", "m_dai", "thanh"]'),
        [isActive] bit NOT NULL CONSTRAINT [SalesProductCatalog_isActive_df] DEFAULT (1),
        CONSTRAINT [SalesProductCatalog_pkey] PRIMARY KEY CLUSTERED ([id])
    );
END;

IF OBJECT_ID(N'dbo.SurfaceOperationPrice', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[SurfaceOperationPrice] (
        [id] bigint NOT NULL IDENTITY(1,1),
        [operationCode] nvarchar(100) NOT NULL,
        [operationName] nvarchar(200) NOT NULL,
        [unitPriceVndPerSqm] float NULL,
        [unitPriceUsdPerSqm] float NULL,
        [isActive] bit NOT NULL CONSTRAINT [SurfaceOperationPrice_isActive_df] DEFAULT (1),
        CONSTRAINT [SurfaceOperationPrice_pkey] PRIMARY KEY CLUSTERED ([id])
    );
END;

COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH