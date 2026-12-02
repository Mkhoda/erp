-- New user type "مدیریت": sees the pages granted to it in دسترسی صفحات, read-only where the page allows it.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MANAGEMENT';
