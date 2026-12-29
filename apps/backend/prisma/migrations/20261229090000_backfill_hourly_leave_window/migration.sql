-- Hourly leave approved before leaveFrom/leaveTo existed stored its window as the day's check-in/check-out.
-- Move the window to leaveFrom/leaveTo and free the punches. Attendance days are NOT recomputed here:
-- run it from the sync page ("اصلاح مرخصی‌های ساعتی قدیمی") after the deploy.
--
-- Only rows that are certainly a leave window are touched: they come from an approved hourly-leave request,
-- still hold exactly the requested times, and the window length equals the granted leave minutes.
-- To undo, the original values are still in AttendanceRequest.requestedIn/requestedOut.
WITH legacy AS (
  SELECT o."id", o."userId", o."gregDate", o."createdAt", o."newCheckIn" AS win_from, o."newCheckOut" AS win_to
  FROM "AttendanceOverride" o
  JOIN "AttendanceRequest" r ON r."id" = o."requestId"
  WHERE o."leaveFrom" IS NULL AND o."leaveTo" IS NULL
    AND o."leaveMinutes" > 0 AND o."forceStatus" IS NULL
    AND NOT o."clearCheckIn" AND NOT o."clearCheckOut"
    AND r."leaveMinutes" = o."leaveMinutes" AND r."targetStatus" IS NULL
    AND o."newCheckIn" = r."requestedIn" AND o."newCheckOut" = r."requestedOut"
    AND EXTRACT(EPOCH FROM (o."newCheckOut" - o."newCheckIn")) = o."leaveMinutes" * 60
),
fixed AS (
  -- Punches corrected earlier on the same day were hidden by the leave; bring them back.
  SELECT l."id", l.win_from, l.win_to, p."newCheckIn" AS in_at, p."newCheckOut" AS out_at,
         COALESCE(p."clearCheckIn", false) AS clear_in, COALESCE(p."clearCheckOut", false) AS clear_out
  FROM legacy l
  LEFT JOIN LATERAL (
    SELECT x."newCheckIn", x."newCheckOut", x."clearCheckIn", x."clearCheckOut"
    FROM "AttendanceOverride" x
    WHERE x."userId" = l."userId" AND x."gregDate" = l."gregDate" AND x."createdAt" < l."createdAt"
      AND NOT EXISTS (SELECT 1 FROM legacy k WHERE k."id" = x."id")
    ORDER BY x."createdAt" DESC
    LIMIT 1
  ) p ON true
)
UPDATE "AttendanceOverride" o
SET "leaveFrom" = f.win_from, "leaveTo" = f.win_to,
    "newCheckIn" = f.in_at, "newCheckOut" = f.out_at,
    "clearCheckIn" = f.clear_in, "clearCheckOut" = f.clear_out
FROM fixed f
WHERE o."id" = f."id";
