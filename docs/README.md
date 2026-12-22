# Library Management System Documentation

Authoritative technical and product documentation for the Library Management System ("Quản lý thư viện" — SE104.R11, Group 15), structured for accurate implementation and AI-assisted development.

> **Language Convention:** All documentation and source code are written in English to keep context concise. Exact Vietnamese UI strings, form titles, enum values, and domain terms from the course report appear strictly inside double quotes (`"..."`). PostgreSQL table and column names strictly preserve the Chapter 4 database design.

## Index

### Overview
- [Project Overview & Roadmap](01-overview/project-overview.md) — Goals, scope boundaries, user roles, 12 requirements (YC1–YC12), quality targets, and phased build plan.

### Technical
- [System Architecture](02-technical/ARCHITECTURE.md) — 3-tier React + FastAPI + PostgreSQL architecture, tech stack, repository layout, cookie-based JWT auth with live DB RBAC, and concurrency protocols.
- [Database Schema & Seed Data](02-technical/database-schema.md) — Exact 21-table Chapter 4 PostgreSQL DDL, constraints, indexes, ER diagram, ORM mapping, and initial seed dataset (including 100 authors).
- [REST API Specification](02-technical/api-spec.md) — Complete `/api/v1` endpoint contract, permission guards, payload schemas, HTTP error envelopes, concurrency conflict payloads, and Excel export routes.

### Product
- [Business Rules, Formulas & Workflows](03-product/business-rules.md) — Complete specification of YC1–YC12, forms BM1–BM12, regulations "QĐ1"–"QĐ12", formulas (2.1)–(2.13), edge-case rules, and DFD algorithms.

### Operations
- [Local Development & Operations Runbook](04-ops/local-dev-and-ops.md) — Docker Compose setup, environment variables, Alembic migrations, idempotent seeding, PostgreSQL backup/restore, and smoke checks.

### Templates
- [Feature Verification Checklist](05-templates/feature-verification-checklist.md) — Reusable QA and self-audit checklist for business logic, concurrency, RBAC, Vietnamese formatting, print forms, and Excel export.

### Design & UI Specifications
- [Design System & Global UI Standards](06-design/DESIGN_SYSTEM.md) — Visual tokens, typography, vertical sidebar layout shell, shadcn/ui control conventions, `dd/MM/yyyy` & VND formatting, `@media print` templates, and global HTTP error handling.
- [UI Redesign & 36-Screen UX Audit Report](06-design/2026-12-22-ui-redesign-audit.md) — Clean Minimalism / Flat 2.0 redesign summary and two-round Neon High end-user UX evaluation scorecard across `MH01`–`MH36`.
- [Navigation Map & Auth/Shell Screens (MH01–MH03)](06-design/screens-navigation.md) — Master 36-screen route index, Figure 5.1 navigation graph, Login (MH01), Main Dashboard (MH02), and Change Password (MH03).
- [Reader & Book Screens (MH04–MH12)](06-design/screens-readers-books.md) — Detailed controls, constraints, and events for Reader Management (MH04–MH08) and Book Management (MH09–MH12).
- [Circulation & Report Screens (MH13–MH18)](06-design/screens-circulation-reports.md) — Detailed controls, constraints, and events for Borrow/Return/Loss/Fine (MH13–MH16) and Statistical Reports (MH17–MH18).
- [Settings, Catalog & Admin Screens (MH19–MH36)](06-design/screens-admin.md) — Detailed controls, constraints, and events for Parameters & Catalogs (MH19–MH28) and Accounts & RBAC (MH29–MH36).

## Quick Reading Guide by Task

| Task Type | Read Only These Docs |
| :--- | :--- |
| Bootstrapping DB / Migrations / Seed | `02-technical/database-schema.md`, `04-ops/local-dev-and-ops.md` |
| Auth, Shell, RBAC Middleware | `02-technical/ARCHITECTURE.md`, `02-technical/api-spec.md`, `06-design/screens-navigation.md` |
| Implementing Readers (YC1–YC3) | `03-product/business-rules.md` (YC1–YC3), `02-technical/api-spec.md`, `06-design/screens-readers-books.md` |
| Implementing Books (YC4–YC5, YC9-Stock) | `03-product/business-rules.md` (YC4–YC5, YC9), `02-technical/api-spec.md`, `06-design/screens-readers-books.md` |
| Implementing Circulation & Reports (YC6–YC10) | `03-product/business-rules.md` (YC6–YC10), `02-technical/api-spec.md`, `06-design/screens-circulation-reports.md` |
| Implementing Settings & Admin (YC11–YC12) | `03-product/business-rules.md` (YC11–YC12), `02-technical/api-spec.md`, `06-design/screens-admin.md` |
| Auditing / QA before release | `05-templates/feature-verification-checklist.md` |
