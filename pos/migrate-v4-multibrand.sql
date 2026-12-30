-- Upgrade migration for existing POS databases (v3 -> v4 Multi-Outlet: The Food Canvas)
-- Makes "The Food Canvas" the parent company and "The Italian Pantry" Outlet #1.
-- Zero data loss: all existing records automatically belong to outlet_id = 1.

CREATE TABLE IF NOT EXISTS pos_outlets (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    tagline VARCHAR(120) NULL,
    logo_url VARCHAR(500) NULL,
    address TEXT NULL,
    phone VARCHAR(30) NULL,
    gstin VARCHAR(30) NULL,
    fssai VARCHAR(30) NULL,
    invoice_prefix VARCHAR(12) NOT NULL DEFAULT 'OUT',
    instagram_handle VARCHAR(80) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO pos_outlets (id, slug, name, tagline, logo_url, address, invoice_prefix, instagram_handle, is_active) VALUES
    (1, 'italian-pantry', 'The Italian Pantry', 'IL BELL FAR NIENTE', '../images/logo-round-png-01 (2).png', 'Ahmedabad, Gujarat', 'TIP', '@the.italianpantry', 1);

-- Users: assign existing admin as Super Admin of The Food Canvas
ALTER TABLE pos_users
    ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NULL AFTER role_id,
    ADD COLUMN IF NOT EXISTS is_super_admin TINYINT(1) NOT NULL DEFAULT 0 AFTER outlet_id;

UPDATE pos_users SET is_super_admin = 1 WHERE role = 'admin' AND outlet_id IS NULL;

-- Scope settings per outlet (composite PK: outlet_id, setting_key)
ALTER TABLE pos_settings
    ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST;
ALTER TABLE pos_settings DROP PRIMARY KEY, ADD PRIMARY KEY (outlet_id, setting_key);

-- Scope invoice counters per outlet (composite PK: outlet_id, series)
ALTER TABLE pos_invoice_counters
    ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST;
ALTER TABLE pos_invoice_counters DROP PRIMARY KEY, ADD PRIMARY KEY (outlet_id, series);

-- Scope operational tables by outlet_id
ALTER TABLE pos_categories ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_cat_outlet (outlet_id);
ALTER TABLE pos_categories DROP INDEX name, ADD UNIQUE KEY uq_cat_outlet_name (outlet_id, name);

ALTER TABLE pos_menu_items ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_menu_outlet (outlet_id);
ALTER TABLE pos_tables ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_tbl_outlet (outlet_id);
ALTER TABLE pos_tables DROP INDEX code, ADD UNIQUE KEY uq_tbl_outlet_code (outlet_id, code);

ALTER TABLE pos_orders ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_ord_outlet_status (outlet_id, status, created_at);
ALTER TABLE pos_kots ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_kot_outlet_status (outlet_id, status, created_at);
ALTER TABLE pos_kots DROP INDEX uq_pos_kots_day_num, ADD UNIQUE KEY uq_pos_kots_outlet_day_num (outlet_id, kot_date, kot_number);

ALTER TABLE pos_payments ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_pay_outlet (outlet_id);
ALTER TABLE pos_qr_requests ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_qr_outlet (outlet_id);
ALTER TABLE pos_ingredients ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_ing_outlet (outlet_id);
ALTER TABLE pos_ingredients DROP INDEX name, ADD UNIQUE KEY uq_ing_outlet_name (outlet_id, name);

ALTER TABLE pos_stock_movements ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_sm_outlet (outlet_id);
ALTER TABLE pos_recipes ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_rec_outlet (outlet_id);

-- Separate Customer Loyalty CRM per outlet
ALTER TABLE pos_customers ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_cust_outlet (outlet_id);
ALTER TABLE pos_customers DROP INDEX phone, ADD UNIQUE KEY uq_cust_outlet_phone (outlet_id, phone);
ALTER TABLE pos_loyalty_txns ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_lt_outlet (outlet_id);

ALTER TABLE pos_expenses ADD COLUMN IF NOT EXISTS outlet_id INT UNSIGNED NOT NULL DEFAULT 1 FIRST, ADD INDEX idx_exp_outlet (outlet_id);

-- Add outlets permission to Admin role
UPDATE pos_roles
SET permissions_json = '["dashboard","billing","tables","orders","menu","recipes","stock","roles","staff","loyalty","expenses","reports","settings","integrations","outlets","kitchen"]'
WHERE name = 'Admin';
