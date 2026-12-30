-- The Italian Pantry POS - MySQL Schema & Seed Data
-- Target: MySQL 5.7+ / 8.0+ / MariaDB 10.3+ (InnoDB, utf8mb4)
-- Import once via GoDaddy cPanel -> phpMyAdmin.

SET NAMES utf8mb4;
SET time_zone = '+05:30';

CREATE TABLE IF NOT EXISTS pos_users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(60) NOT NULL UNIQUE,
    display_name VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'admin',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_settings (
    setting_key VARCHAR(64) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_invoice_counters (
    series VARCHAR(40) PRIMARY KEY,
    last_number INT UNSIGNED NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_categories (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    sort_order INT NOT NULL DEFAULT 0,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_menu_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    category_id INT UNSIGNED NOT NULL,
    external_id VARCHAR(80) NULL UNIQUE,
    name VARCHAR(140) NOT NULL,
    description TEXT NULL,
    image_url VARCHAR(500) NULL,
    price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    gst_rate DECIMAL(5,2) NOT NULL DEFAULT 5.00,
    is_veg TINYINT(1) NOT NULL DEFAULT 1,
    is_available TINYINT(1) NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_menu_category
        FOREIGN KEY (category_id) REFERENCES pos_categories(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    INDEX idx_pos_menu_cat_avail (category_id, is_available)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_tables (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(60) NOT NULL,
    zone VARCHAR(60) NOT NULL DEFAULT 'AC Hall',
    capacity TINYINT UNSIGNED NOT NULL DEFAULT 4,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_orders (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_number VARCHAR(40) NOT NULL UNIQUE,
    invoice_number VARCHAR(50) NULL UNIQUE,
    order_type ENUM('dine_in', 'takeaway', 'delivery') NOT NULL DEFAULT 'dine_in',
    table_id INT UNSIGNED NULL,
    customer_name VARCHAR(120) NULL,
    customer_phone VARCHAR(30) NULL,
    customer_address TEXT NULL,
    notes TEXT NULL,
    status ENUM('open', 'settled', 'void') NOT NULL DEFAULT 'open',
    subtotal DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    discount_type ENUM('none', 'percent', 'flat') NOT NULL DEFAULT 'none',
    discount_value DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    discount_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    taxable_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    cgst_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    sgst_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    round_off DECIMAL(6,2) NOT NULL DEFAULT 0.00,
    grand_total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    tax_inclusive TINYINT(1) NOT NULL DEFAULT 0,
    is_held TINYINT(1) NOT NULL DEFAULT 0,
    bill_printed TINYINT(1) NOT NULL DEFAULT 0,
    bill_printed_at DATETIME NULL,
    void_reason VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    settled_at DATETIME NULL,
    CONSTRAINT fk_pos_orders_table
        FOREIGN KEY (table_id) REFERENCES pos_tables(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    INDEX idx_pos_orders_status_date (status, created_at),
    INDEX idx_pos_orders_settled_at (settled_at),
    INDEX idx_pos_orders_table_status (table_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_order_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id INT UNSIGNED NOT NULL,
    menu_item_id INT UNSIGNED NULL,
    item_name VARCHAR(140) NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    gst_rate DECIMAL(5,2) NOT NULL DEFAULT 5.00,
    is_veg TINYINT(1) NOT NULL DEFAULT 1,
    qty INT UNSIGNED NOT NULL DEFAULT 1,
    item_note TEXT NULL,
    kot_sent_qty INT UNSIGNED NOT NULL DEFAULT 0,
    line_total DECIMAL(10,2) NOT NULL,
    CONSTRAINT fk_pos_order_items_order
        FOREIGN KEY (order_id) REFERENCES pos_orders(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_pos_order_items_menu
        FOREIGN KEY (menu_item_id) REFERENCES pos_menu_items(id)
        ON DELETE SET NULL,
    INDEX idx_pos_order_items_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_kots (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id INT UNSIGNED NOT NULL,
    kot_number INT UNSIGNED NOT NULL,
    kot_date DATE NOT NULL,
    order_type ENUM('dine_in', 'takeaway', 'delivery') NOT NULL,
    table_label VARCHAR(40) NOT NULL,
    customer_label VARCHAR(120) NULL,
    order_note TEXT NULL,
    is_delta TINYINT(1) NOT NULL DEFAULT 0,
    status ENUM('pending', 'preparing', 'ready', 'served', 'void') NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_kots_order
        FOREIGN KEY (order_id) REFERENCES pos_orders(id)
        ON DELETE CASCADE,
    INDEX idx_pos_kots_status (status, created_at),
    UNIQUE KEY uq_pos_kots_day_num (kot_date, kot_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_kot_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kot_id INT UNSIGNED NOT NULL,
    order_item_id INT UNSIGNED NULL,
    item_name VARCHAR(140) NOT NULL,
    qty INT UNSIGNED NOT NULL,
    item_note TEXT NULL,
    CONSTRAINT fk_pos_kot_items_kot
        FOREIGN KEY (kot_id) REFERENCES pos_kots(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_pos_kot_items_order_item
        FOREIGN KEY (order_item_id) REFERENCES pos_order_items(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_payments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id INT UNSIGNED NOT NULL,
    method ENUM('cash', 'upi', 'card') NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    tendered_amount DECIMAL(10,2) NULL,
    change_due DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    reference_no VARCHAR(100) NULL,
    paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_payments_order
        FOREIGN KEY (order_id) REFERENCES pos_orders(id)
        ON DELETE CASCADE,
    INDEX idx_pos_payments_order (order_id),
    INDEX idx_pos_payments_method_date (method, paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_qr_requests (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    table_id INT UNSIGNED NOT NULL,
    table_code VARCHAR(20) NOT NULL,
    customer_name VARCHAR(120) NULL,
    customer_phone VARCHAR(30) NULL,
    notes TEXT NULL,
    status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    approved_order_id INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_pos_qr_table
        FOREIGN KEY (table_id) REFERENCES pos_tables(id)
        ON DELETE CASCADE,
    INDEX idx_pos_qr_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_qr_request_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    qr_request_id INT UNSIGNED NOT NULL,
    menu_item_id INT UNSIGNED NULL,
    item_name VARCHAR(140) NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    gst_rate DECIMAL(5,2) NOT NULL DEFAULT 5.00,
    is_veg TINYINT(1) NOT NULL DEFAULT 1,
    qty INT UNSIGNED NOT NULL DEFAULT 1,
    item_note TEXT NULL,
    CONSTRAINT fk_pos_qr_items_req
        FOREIGN KEY (qr_request_id) REFERENCES pos_qr_requests(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_pos_qr_items_menu
        FOREIGN KEY (menu_item_id) REFERENCES pos_menu_items(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Default Settings (safe to re-run with INSERT IGNORE)
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO pos_settings (setting_key, setting_value) VALUES
    ('store_name', 'The Italian Pantry'),
    ('store_address', 'Ahmedabad, Gujarat'),
    ('store_phone', ''),
    ('gstin', ''),
    ('fssai', ''),
    ('invoice_prefix', 'TIP'),
    ('default_gst_rate', '5.00'),
    ('tax_inclusive', '0'),
    ('paper_width', '80mm'),
    ('upi_id', ''),
    ('receipt_footer', 'Thank you for dining with us! Visit again.'),
    ('auto_print_kot', '0'),
    ('google_review_url', 'https://www.google.com/search?sca_esv=1aa2181320e8cba3&sxsrf=ANbL-n6O9xd0wrwde5k8Vc5V10_5Zk5Ljw:1781373694204&si=AL3DRZEsmMGCryMMFSHJ3StBhOdZ2-6yYkXd_doETEE1OR-qOWW7Jan7UtVdwbzfbEWFW6l9wLrC17M89AlI3gBLKH_H4o-AZgJziBsKcJ-jrPKP_vuXb7kyFfoOJhs5rnJbgNXtuHfebMebmQiyjVsewNeb-BFfQw%3D%3D&q=The+Italian+Pantry+Reviews&sa=X&ved=2ahUKEwjF_ISS5oSVAxWLS2wGHXkRLz4Q0bkNegQIOxAF&biw=1536&bih=730&dpr=1.25');

-- ---------------------------------------------------------------------------
-- Default Dine-in Tables (T1 - T10 with Zones)
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO pos_tables (code, name, zone, capacity, is_active, sort_order) VALUES
    ('T1', 'Table 1', 'AC Hall', 2, 1, 1),
    ('T2', 'Table 2', 'AC Hall', 2, 1, 2),
    ('T3', 'Table 3', 'AC Hall', 4, 1, 3),
    ('T4', 'Table 4', 'AC Hall', 4, 1, 4),
    ('T5', 'Table 5', 'AC Hall', 4, 1, 5),
    ('T6', 'Table 6', 'AC Hall', 4, 1, 6),
    ('T7', 'Table 7', 'Outdoor', 6, 1, 7),
    ('T8', 'Table 8', 'Outdoor', 6, 1, 8),
    ('T9', 'Table 9', 'Outdoor', 4, 1, 9),
    ('T10', 'Table 10', 'Outdoor', 8, 1, 10);

-- ---------------------------------------------------------------------------
-- Starter Categories
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO pos_categories (name, sort_order, is_active) VALUES
    ('Starters', 1, 1),
    ('Pasta', 2, 1),
    ('Pizza', 3, 1),
    ('Beverages', 4, 1),
    ('Desserts', 5, 1),
    ('Pantry Retail', 6, 1);

-- ---------------------------------------------------------------------------
-- Starter Menu Items (only inserted if pos_menu_items is empty)
-- Update prices/items anytime in POS -> Menu Manager, or import from Website.
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'food-1', 'Extra Virgin Olive Oil (250ml)', 'Cold-pressed Tuscan olives, rich peppery finish.', '../images/olive-oil.jpg', 650.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Pantry Retail';

INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'food-2', 'Artisan Penne Arrabbiata', 'Bronze-drawn pasta in spicy San Marzano garlic tomato sauce.', 'https://images.unsplash.com/photo-1621996346565-e3dbc353d2e5?auto=format&fit=crop&w=400&q=80', 380.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Pasta';

INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'seed-pizza-1', 'Margherita Napoletana', 'San Marzano tomatoes, fresh buffalo mozzarella, basil.', '../images/plate.jpg', 420.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Pizza';

INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'seed-starter-1', 'Classic Bruschetta', 'Toasted sourdough with marinated tomatoes, basil & EVOO.', '../images/bread.jpg', 260.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Starters';

INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'seed-bev-1', 'Iced Lemon Espresso', 'Double shot Italian espresso over ice with citrus twist.', '', 180.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Beverages';

INSERT IGNORE INTO pos_menu_items (category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order)
SELECT c.id, 'seed-des-1', 'Classic Tiramisu', 'Mascarpone cream layered with espresso-soaked savoiardi.', '', 320.00, 5.00, 1, 1, 1
FROM pos_categories c WHERE c.name = 'Desserts';

-- NOTE: Leave pos_users empty on first import.
-- Visiting https://theitalianpantry.in/pos/ will prompt you to create the initial Admin login securely.

-- ---------------------------------------------------------------------------
-- v3 Management Modules (Roles, Stock, Recipes, Loyalty, Expenses)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pos_roles (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(60) NOT NULL UNIQUE,
    description VARCHAR(200) NULL,
    permissions_json TEXT NOT NULL,
    is_system TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
    CONSTRAINT fk_pos_sm_ing FOREIGN KEY (ingredient_id) REFERENCES pos_ingredients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pos_recipes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    menu_item_id INT UNSIGNED NOT NULL,
    ingredient_id INT UNSIGNED NOT NULL,
    qty_per_serving DECIMAL(12,3) NOT NULL DEFAULT 0.000,
    UNIQUE KEY uq_pos_recipe_item_ing (menu_item_id, ingredient_id),
    CONSTRAINT fk_pos_rec_menu FOREIGN KEY (menu_item_id) REFERENCES pos_menu_items(id) ON DELETE CASCADE,
    CONSTRAINT fk_pos_rec_ing FOREIGN KEY (ingredient_id) REFERENCES pos_ingredients(id) ON DELETE CASCADE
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
    CONSTRAINT fk_pos_lt_cust FOREIGN KEY (customer_id) REFERENCES pos_customers(id) ON DELETE CASCADE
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

INSERT IGNORE INTO pos_roles (name, description, permissions_json, is_system) VALUES
    ('Admin', 'Full access to all POS, stock, and settings modules.', '["dashboard","billing","tables","orders","menu","recipes","stock","roles","staff","loyalty","expenses","reports","settings","integrations","kitchen"]', 1),
    ('Manager', 'Runs daily operations, stock, expenses, and reports.', '["dashboard","billing","tables","orders","menu","recipes","stock","loyalty","expenses","reports","kitchen"]', 1),
    ('Cashier', 'Takes orders, prints bills, settles payments, and manages loyalty.', '["dashboard","billing","tables","orders","loyalty"]', 1),
    ('Waiter', 'Views tables, creates dine-in orders, and sends KOTs.', '["tables","billing","orders"]', 1),
    ('Kitchen', 'Uses Kitchen Display Screen to prepare and serve KOTs.', '["kitchen"]', 1);

INSERT IGNORE INTO pos_ingredients (name, unit, current_stock, min_stock, unit_cost) VALUES
    ('Buffalo Mozzarella', 'g', 3000.000, 800.000, 1.20),
    ('San Marzano Sauce', 'ml', 5000.000, 1000.000, 0.35),
    ('Artisan Penne Pasta', 'g', 6000.000, 1500.000, 0.40),
    ('Extra Virgin Olive Oil', 'ml', 4000.000, 750.000, 1.50),
    ('Sourdough Bread', 'pcs', 40.000, 10.000, 28.00),
    ('Mascarpone Cream', 'g', 1500.000, 500.000, 1.40);

INSERT IGNORE INTO pos_settings (setting_key, setting_value) VALUES
    ('loyalty_enabled', '1'),
    ('loyalty_points_per_100', '5'),
    ('loyalty_point_value', '1.00'),
    ('webhook_url', ''),
    ('razorpay_key_id', ''),
    ('swiggy_outlet_id', ''),
    ('zomato_outlet_id', ''),
    ('tally_enabled', '0');

-- ---------------------------------------------------------------------------
-- v4 Multi-Outlet Support: The Food Canvas (Parent Company) -> Outlets
-- For fresh installs, run schema.sql followed by migrate-v4-multibrand.sql.
-- ---------------------------------------------------------------------------
