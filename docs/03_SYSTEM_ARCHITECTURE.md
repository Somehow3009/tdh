# 03. SYSTEM ARCHITECTURE SPECIFICATION

## 1. Architectural Style & Tech Stack
- **Architecture:** Service-Driven Architecture (SDA) / Agentic OS Component.
- **Frontend:** Next.js 14 (App Router, TypeScript, Tailwind CSS, Shadcn/UI, Lucide Icons).
- **Backend API:** Node.js (Express / TypeScript) or FastAPI (Python 3.12).
- **ORM & Database:** Prisma ORM targeting Microsoft SQL Server (MSSQL). The isolated `DTHPortal` test database has been migrated from the verified SQLite backup; production backup/restore and acceptance checks remain pending.
- **Authentication:** JWT (JSON Web Tokens) + bcrypt password hashing.
- **Export Engine:** PDFKit / ExcelJS for ISO Form KD-QT01-F03 generation.

## 2. Server-Side Data Masking Middleware Architecture
```
[ Client Request ] ──► [ JWT Authentication Middleware ]
                             │
                             ▼
                 [ Controller / Service Layer ]
                             │
                             ▼
                 [ Data Masking Middleware ]
                             │
             ┌───────────────┴───────────────┐
             ▼                               ▼
     (Role is SALES_STAFF /         (Role is MANAGER /
      SALES_MANAGER)                 EXECUTIVE)
             │                               │
    [ Strip Factory Cost &          [ Preserve Full Data Payload ]
     Gross Margin Fields ]                   │
             │                               │
             └───────────────┬───────────────┘
                             ▼
                    [ JSON Response ]
```
