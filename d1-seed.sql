-- I.R.O.N. (Institutional Recruitment & Operations Network)
-- Clean Bootstrap Seed Template for Cloudflare D1 (Run AFTER schema.sql)
-- Do NOT commit real password hashes. Copy this file to d1-seed.local.sql (gitignored)
-- and replace the placeholders below using the PBKDF2 command in CLOUDFLARE_DEPLOY.md.
-- Default username: Tpo_admin

INSERT OR IGNORE INTO users (
    id, username, password_hash, salt, role, drive_id, company_name, full_name, is_active, token_version, created_at
) VALUES (
    'usr_tpo_admin',
    'Tpo_admin',
    '<GENERATED_PBKDF2_SHA256_HASH_HEX>',
    '<GENERATED_16_BYTE_SALT_HEX>',
    'TPO',
    NULL,
    NULL,
    'Head of Training & Placement',
    1,
    1,
    datetime('now')
);
