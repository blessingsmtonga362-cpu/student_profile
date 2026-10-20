CREATE TABLE IF NOT EXISTS authentication_email_tokens (
  id VARCHAR(64) PRIMARY KEY,
  purpose VARCHAR(32) NOT NULL,
  "userId" UUID NOT NULL,
  email VARCHAR(254) NOT NULL,
  fingerprint VARCHAR(64),
  "createdAt" TIMESTAMP NOT NULL,
  "expiresAt" TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_email_tokens_user_purpose
  ON authentication_email_tokens ("userId", purpose);

CREATE INDEX IF NOT EXISTS idx_auth_email_tokens_expires_at
  ON authentication_email_tokens ("expiresAt");
