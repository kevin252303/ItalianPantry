-- Upgrade migration for existing POS databases (v2 -> v3)
-- Adds: Roles, Staff role/phone fields, Stock Management, Recipes,
--       Loyalty Program (CRM), Expenses, and Integration settings.

CREATE TABLE IF NOT EXISTS pos_roles (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(60) NOT NULL UNIQUE,
    description VARCHAR(200) NULL,
    permissions_json TEXT NOT NULL,
    is_system TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE pos_users
    ADD COLUMN IF NOT EXISTS role_id INT UNSIGNED NULL AFTER role,
    ADD COLUMN IF NOT EXISTS phone VARCHAR(30) NULL AFTER display_name,
    ADD COLUMN IF NOT EXISTS join_date DATE NULL AFTER phone;

CREATE TABLE IF NOT EXISTS pos_ingredients (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    unit VARCHAR(16) NOT NULL DEFAULT 'g',
    current_stock DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    min_stock DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    unit_cost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_stock_movements (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ingredient_id INT UNSIGNED NOT NULL,
    change_type ENUM('purchase', 'order_deduct', 'waste', 'adjustment') NOT NULL,
    qty_delta DECIMAL(12,3) NOT NULL,
    unit_cost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    note VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_sm_ing
        FOREIGN KEY (ingredient_id) REFERENCES pos_ingredients(id)
        ON DELETE CASCADE,
    INDEX idx_pos_sm_ing_date (ingredient_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_recipes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    menu_item_id INT UNSIGNED NOT NULL,
    ingredient_id INT UNSIGNED NOT NULL,
    qty_per_serving DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    UNIQUE KEY uq_pos_recipe_item_ing (menu_item_id, ingredient_id),
    CONSTRAINT fk_pos_rec_menu
        FOREIGN KEY (menu_item_id) REFERENCES pos_menu_items(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_pos_rec_ing
        FOREIGN KEY (ingredient_id) REFERENCES pos_ingredients(id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_customers (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    phone VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    total_visits INT UNSIGNED NOT NULL DEFAULT 0,
    total_spend DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    points_balance INT NOT NULL DEFAULT 0,
    tier VARCHAR(20) NOT NULL DEFAULT 'Bronze',
    last_visit DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_loyalty_txns (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id INT UNSIGNED NOT NULL,
    order_id INT UNSIGNED NULL,
    txn_type ENUM('earn', 'redeem', 'adjust') NOT NULL,
    points INT NOT NULL,
    note VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_lt_cust
        FOREIGN KEY (customer_id) REFERENCES pos_customers(id)
        ON DELETE CASCADE,
    INDEX idx_pos_lt_cust (customer_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_expenses (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    expense_date DATE NOT NULL,
    category VARCHAR(60) NOT NULL,
    title VARCHAR(160) NOT NULL,
    amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    payment_method ENUM('cash', 'upi', 'card', 'bank') NOT NULL DEFAULT 'cash',
    notes TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_pos_exp_date (expense_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed default roles
INSERT IGNORE INTO pos_roles (name, description, permissions_json, is_system) VALUES
    ('Admin', 'Full access to all POS, stock, and settings modules.', '["dashboard","billing","tables","orders","menu","recipes","stock","roles","staff","loyalty","expenses","reports","settings","integrations","kitchen"]', 1),
    ('Manager', 'Runs daily operations, stock, expenses, and reports.', '["dashboard","billing","tables","orders","menu","recipes","stock","loyalty","expenses","reports","kitchen"]', 1),
    ('Cashier', 'Takes orders, prints bills, settles payments, and manages loyalty.', '["dashboard","billing","tables","orders","loyalty"]', 1),
    ('Waiter', 'Views tables, creates dine-in orders, and sends KOTs.', '["tables","billing","orders"]', 1),
    ('Kitchen', 'Uses Kitchen Display Screen to prepare and serve KOTs.', '["kitchen"]', 1);

-- Seed starter Italian Pantry ingredients
INSERT IGNORE INTO pos_ingredients (name, unit, current_stock, min_stock, unit_cost) VALUES
    ('Buffalo Mozzarella', 'g', 3000.000, 800.000, 1.20),
    ('San Marzano Sauce', 'ml', 5000.000, 1000.000, 0.35),
    ('Artisan Penne Pasta', 'g', 6000.000, 1500.000, 0.40),
    ('Extra Virgin Olive Oil', 'ml', 4000.000, 750.000, 1.50),
    ('Sourdough Bread', 'pcs', 40.000, 10.000, 28.00),
    ('Mascarpone Cream', 'g', 1500.000, 500.000, 1.40);

-- New loyalty & integration settings
INSERT IGNORE INTO pos_settings (setting_key, setting_value) VALUES
    ('loyalty_enabled', '1'),
    ('loyalty_points_per_100', '5'),
    ('loyalty_point_value', '1.00'),
    ('webhook_url', ''),
    ('razorpay_key_id', ''),
    ('swiggy_outlet_id', ''),
    ('zomato_outlet_id', ''),
    ('tally_enabled', '0');
