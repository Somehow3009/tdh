# User Provisioning and Deployment Readiness

## Account provisioning

- System Admin can create one account in the Admin portal or import a `.xlsx` file with up to 500 rows.
- The template columns are `username`, `fullName`, `role`, `departmentCode`, `positionLevel`, and optional `managerUsername`.
- A file is validated in full before creation. Invalid rows or duplicate usernames prevent the entire batch from being created.
- The service generates a cryptographically random temporary password. The password is shown once after creation/import and is not written to the database in plain text.
- The account must change that password at first login. While the flag is active, protected API routes reject requests other than password change.
- If a user forgets a changed password, an Admin issues a new temporary password. The system cannot reveal or recover the previous password.
- Temporary credentials must be delivered to each user through a separate, trusted channel. Do not email or commit the downloaded credential CSV.

## Before enabling these changes on a database

The Prisma `User` model now includes password rotation state and last-reset metadata. Back up the target database, verify the backup, then apply the schema using the deployment's approved database change procedure. This implementation has not run `prisma db push` against the local SQLite file.

## Deployment checklist

1. Choose and configure the target database. The current Prisma datasource is SQLite; a multi-instance/team production deployment needs a reviewed PostgreSQL provider migration or a documented single-instance SQLite operating plan.
2. Create a production-only `JWT_SECRET` with high entropy, configure HTTPS, and keep `.env`/credentials out of source control.
3. Apply the user security fields to the target database using a verified backup and a reviewed migration procedure.
4. Generate a separate temporary-password delivery procedure for Admins. No email/SMS reset integration is configured; Admin reset is the recovery path.
5. Build and run the application checks against a non-production database and perform a role-by-role acceptance run before inviting the team.
6. Review the repository's sample/demo accounts and seed behavior before production; do not seed shared demo credentials into production.

