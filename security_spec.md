# Security Specification — Daily Reports Firestore Rules

## 1. Data Invariants
1. Every authenticated request requires `request.auth != null`, non-null email, and `request.auth.token.email_verified == true`.
2. `/users/{userEmail}` document ID must equal the lowercase email address (`.size() <= 254`), and only `faris.s@powercommerce.com` may self-bootstrap once as `super_admin`.
3. Only active allowlisted users (`active == true`) can read or write `/reports/{reportId}`.
4. Standard `admin` users can create, edit, deactivate, or delete only `role == "user"` accounts; they cannot alter `admin` or `super_admin` documents or promote anyone.
5. `super_admin` users cannot demote, deactivate, or delete themselves.
6. `/reports/{reportId}` document ID must strictly equal `{userId}_{YYYY-MM-DD}`, with `doneItems.size() <= 100` and `plannedItems.size() <= 100`.
7. Standard users and standard admins can only create, update, or delete their own reports (`userId == request.auth.uid`); only `super_admin` can edit or delete another developer's report.
8. `createdAt` is immutable and must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.

## 2. Adversarial Payloads Blocked
1. Unauthenticated read/write to `/users` or `/reports`.
2. Signed-in user with `email_verified: false` attempting owner bootstrap or report access.
3. Non-allowlisted user attempting to create `/users/{theirEmail}` with `role: "super_admin"`.
4. Standard `user` updating their own `/users/{email}` doc to set `role: "admin"` or `active: true`.
5. Standard `admin` attempting to promote a `user` to `admin` or `super_admin`.
6. Standard `admin` attempting to deactivate or delete an `admin` or `super_admin` doc.
7. `super_admin` attempting to delete or demote their own `/users/{email}` doc.
8. Any user writing a shadow/ghost field (`isAdmin: true`) to `/users` or `/reports`.
9. Standard `user` writing a report with `userId` belonging to another UID or mismatched `reportId`.
10. Standard `user` listing all documents in `/reports` without `where("userId", "==", uid)`.
11. Standard `admin` attempting to `update` or `delete` another developer's report.
12. Any user writing an oversized array (`doneItems.size() > 100`) or backdating `createdAt`.
