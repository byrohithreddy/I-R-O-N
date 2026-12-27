-- I.R.O.N. (Institutional Recruitment & Operations Network)
-- Clean Bootstrap Seed for Cloudflare D1 (Run AFTER schema.sql / 0001_initial_schema.sql)
-- Default TPO Administrator (password hashed with salted PBKDF2-SHA256, 100k iterations)
-- Default username: Tpo_admin

INSERT OR IGNORE INTO users (
    id, username, password_hash, salt, role, drive_id, company_name, full_name, is_active, token_version, created_at
) VALUES (
    'usr_tpo_admin',
    'Tpo_admin',
    '8bf8a9f9914db7c8366b320810244a75685ad96312a37afe0cb19338f3ec4a47',
    '7d449ebcb43c1fc8160e9a7d12d4c200',
    'TPO',
    NULL,
    NULL,
    'Head of Training & Placement',
    1,
    1,
    datetime('now')
);
