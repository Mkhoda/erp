-- Rows saved before the request log masked its secrets (src/common/redact.ts) still hold passwords, one-time codes,
-- keys and sign-in tokens. Mask those values in place; every row and all its other fields stay.
-- This cannot be undone, on purpose.
--
-- The bodies are JSON cut at 2000 characters, so they are edited as text: a value may end where the text ends.
CREATE FUNCTION pg_temp.mask_secrets(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
    regexp_replace(
      regexp_replace(t,
        '("(?:[a-z0-9_-]*(?:password|passwd|passcode|pwd|secret|credential|api[_-]?key|private[_-]?key|access[_-]?key|p256dh)[a-z0-9_-]*|[a-z0-9_-]*(?:token|cookie|jwt|authorization)|auth|pin|otp|otp_[a-z0-9_]+)"\s*:\s*)"(?:[^"\\]|\\.)+(?:\\?$|")',
        '\1"***"', 'gi'),
      '("(?:password|newPassword|otp|pin)"\s*:\s*)[0-9]+', '\1"***"', 'gi'),
    'eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?', '***', 'g')
$$;

UPDATE "RequestLog"
SET "body" = pg_temp.mask_secrets("body"),
    "response" = pg_temp.mask_secrets("response"),
    "errorMsg" = pg_temp.mask_secrets("errorMsg"),
    "path" = split_part("path", '?', 1)
WHERE "body" IS DISTINCT FROM pg_temp.mask_secrets("body")
   OR "response" IS DISTINCT FROM pg_temp.mask_secrets("response")
   OR "errorMsg" IS DISTINCT FROM pg_temp.mask_secrets("errorMsg")
   OR "path" LIKE '%?%';
