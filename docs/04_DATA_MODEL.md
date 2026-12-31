# 04. DATA MODEL & DATABASE SCHEMA

> **Current SQL Server implementation:** `prisma/schema.prisma` is authoritative. Primary keys and database foreign keys use SQL Server `BIGINT`; APIs serialize those IDs as decimal strings to preserve the full 64-bit range in JavaScript clients. Domain values that were modeled as Prisma enums are stored as strings, validated by application constants, and protected by SQL Server `CHECK` constraints in the initial migration. The PostgreSQL DDL below is a legacy design reference, not a script to apply to SQL Server. Keep these constraints in future reviewed migrations because Prisma's schema language does not model `CHECK` constraints.

`ProductCostingProfileAudit` stores before/after field values, import batch, backup reference, actor, and separate Technical/Pricing approvers for profile imports. The importer is dry-run by default and only writes after explicit apply flags and active-role checks. These application controls do not prevent direct SQL updates; database credentials and grants must be restricted separately by the DBA.

### TD SHIELDWOOD specification catalog

`ProductSpecification` stores the product catalog, dimensions, finish/treatment/surface options, source workbook/sheet/row, workbook SHA-256, and specification version. Repeated physical lengths from a workbook range are stored in `lengthOptionsJson`; a single length is also stored in `lengthMm`. Missing source dimensions remain `NULL`.

`ProductSpecificationCostingProfile` maps one specification and physical length to an active `ProductCostingProfile`, finishing option, and effective profile version. Its foreign keys preserve the existing costing profiles; unique constraints prevent duplicate links while allowing the API to detect multiple distinct matching profiles. `APPROVED_LENGTH_INDEPENDENT` is allowed only for explicitly reviewed length rows such as OUT_01.1. Quotations store the selected specification, profile/version, dimensions, and calculated price in their immutable item snapshot.

The additive SQL Server migration is `prisma/migrations/20261230100000_product_specifications/`. The specification importer defaults to dry-run and is idempotent and transactional. Apply normally requires the approved `DTHPortal_PricingDev` target, reviewed workbook hash, verified backup reference, and active distinct role accounts. The explicit `--approved-company-target-no-backup` fast-track is restricted to `tdhportalvm/DTHPortal`, still requires the reviewed hash and active distinct role accounts, and must only be used with explicit operator authorization. It was used for the authorized 2026-12-30 deployment.

## 1. DBML Specification
```dbml
Enum DepartmentCode {
  SALES
  TECHNICAL
  PRICING
  EXECUTIVE
}

Enum PositionLevel {
  STAFF
  MANAGER
}

Enum DataStatus {
  DRAFT
  PENDING_APPROVAL
  ACTIVE
  ARCHIVED
}

Enum ApprovalStatus {
  AUTO_APPROVED
  PENDING_SALES_MGR
  PENDING_PRICING
  PENDING_EXEC
  APPROVED
  REJECTED
}

Table users {
  id bigint [primary key, increment]
  username varchar [not null, unique]
  full_name varchar [not null]
  department_code DepartmentCode [not null]
  position_level PositionLevel [not null]
  manager_id bigint [ref: > users.id]
  created_at timestamp [default: `now()`]
}

Table price_bank {
  id bigint [primary key, increment]
  material_code varchar [not null]
  material_name varchar [not null]
  unit varchar [not null]
  unit_price_vnd decimal [not null]
  status DataStatus [default: 'ACTIVE']
  price_version varchar [default: 'price_v2026.1']
  created_by bigint [ref: > users.id]
  approved_by bigint [ref: > users.id]
  updated_at timestamp [default: `now()`]
}

Table technical_norms {
  id bigint [primary key, increment]
  structure_type varchar [not null]
  wood_yield_factor decimal [not null]
  glue_norm_kg_sqm decimal [not null]
  status DataStatus [default: 'ACTIVE']
  norm_version varchar [default: 'norm_v2026.1']
  created_by bigint [ref: > users.id]
  approved_by bigint [ref: > users.id]
  updated_at timestamp [default: `now()`]
}

Table rfq_quotations {
  id bigint [primary key, increment]
  rfq_code varchar [unique, not null]
  customer_name varchar [not null]
  product_category varchar [not null]
  spec_type varchar [not null]
  wood_face_type varchar [not null]
  sub_frame_package varchar
  area_sqm decimal [not null]
  sales_multiplier decimal [default: 1.0]
  calculated_factory_cost decimal [not null]
  proposed_price_vnd decimal [not null]
  quote_version varchar [default: 'v1.0']
  approval_status ApprovalStatus [default: 'AUTO_APPROVED']
  sla_status varchar [default: 'GREEN']
  created_by_user_id bigint [ref: > users.id, not null]
  assigned_manager_id bigint [ref: > users.id]
  created_at timestamp [default: `now()`]
}
```

`RfqQuotation` stores `internalNotes`, `customerNotes`, order discount, discount reason, market `dealStatus`, `lostReason`, and the selected personal terms-preset reference. `RfqBomItem` also has distinct internal/customer note fields. Multi-item quotation snapshots preserve per-line notes and discounts for version history. `User.preferredSalesTermsPresetId` stores each Sales user's single preferred personal terms preset; the company standard remains application-provided. `RfqNotification.createdByUserId` records the actor for manager-sent in-app reminders. `NotificationEmailOutbox` stores one durable delivery row per event for the fixed recipient, including retry state, attempt count, lease, and safe last-error code. Its unique event key prevents duplicate email rows when the same notice is visible to multiple Managers. The SQL Server outbox migration is tracked at `prisma/migrations/20261222000000_notification_email_outbox/` and is applied in the current `DTHPortal` test database; verify `npx prisma migrate status` separately for each other environment.

For the full, current SQL Server table inventory and relationships, see `docs/refactor/DATABASE_SCHEMA_GUIDE.md`. The DBML and PostgreSQL DDL in this document are historical design references, not the current physical schema.

## 2. PostgreSQL DDL SQL Schema
```sql
CREATE TYPE department_code_enum AS ENUM ('SALES', 'TECHNICAL', 'PRICING', 'EXECUTIVE');
CREATE TYPE position_level_enum AS ENUM ('STAFF', 'MANAGER');
CREATE TYPE data_status_enum AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'ARCHIVED');
CREATE TYPE approval_status_enum AS ENUM ('AUTO_APPROVED', 'PENDING_SALES_MGR', 'PENDING_PRICING', 'PENDING_EXEC', 'APPROVED', 'REJECTED');

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    department_code department_code_enum NOT NULL,
    position_level position_level_enum NOT NULL,
    manager_id INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE price_bank (
    id SERIAL PRIMARY KEY,
    material_code VARCHAR(50) NOT NULL,
    material_name VARCHAR(150) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    unit_price_vnd NUMERIC(15, 2) NOT NULL,
    status data_status_enum DEFAULT 'ACTIVE',
    price_version VARCHAR(20) DEFAULT 'price_v2026.1',
    created_by INT REFERENCES users(id),
    approved_by INT REFERENCES users(id),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE technical_norms (
    id SERIAL PRIMARY KEY,
    structure_type VARCHAR(50) NOT NULL,
    wood_yield_factor NUMERIC(5, 2) NOT NULL,
    glue_norm_kg_sqm NUMERIC(5, 2) NOT NULL,
    status data_status_enum DEFAULT 'ACTIVE',
    norm_version VARCHAR(20) DEFAULT 'norm_v2026.1',
    created_by INT REFERENCES users(id),
    approved_by INT REFERENCES users(id),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE rfq_quotations (
    id SERIAL PRIMARY KEY,
    rfq_code VARCHAR(50) UNIQUE NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    product_category VARCHAR(50) NOT NULL,
    spec_type VARCHAR(50) NOT NULL,
    wood_face_type VARCHAR(50) NOT NULL,
    sub_frame_package VARCHAR(20),
    area_sqm NUMERIC(10, 2) NOT NULL,
    sales_multiplier NUMERIC(5, 2) DEFAULT 1.0,
    calculated_factory_cost NUMERIC(15, 2) NOT NULL,
    proposed_price_vnd NUMERIC(15, 2) NOT NULL,
    quote_version VARCHAR(10) DEFAULT 'v1.0',
    approval_status approval_status_enum DEFAULT 'AUTO_APPROVED',
    sla_status VARCHAR(10) DEFAULT 'GREEN',
    created_by_user_id INT REFERENCES users(id) NOT NULL,
    assigned_manager_id INT REFERENCES users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```
