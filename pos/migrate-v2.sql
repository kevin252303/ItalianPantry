-- Upgrade migration for existing POS databases (v1 -> v2)
-- Run ONLY if you already imported the earlier pos/schema.sql.

ALTER TABLE pos_tables
    ADD COLUMN IF NOT EXISTS zone VARCHAR(60) NOT NULL DEFAULT 'AC Hall' AFTER name;

UPDATE pos_tables SET zone = 'Outdoor' WHERE code IN ('T7', 'T8', 'T9', 'T10');

ALTER TABLE pos_orders
    ADD COLUMN IF NOT EXISTS is_held TINYINT(1) NOT NULL DEFAULT 0 AFTER tax_inclusive,
    ADD COLUMN IF NOT EXISTS bill_printed TINYINT(1) NOT NULL DEFAULT 0 AFTER is_held,
    ADD COLUMN IF NOT EXISTS bill_printed_at DATETIME NULL AFTER bill_printed;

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

INSERT IGNORE INTO pos_settings (setting_key, setting_value) VALUES
    ('google_review_url', 'https://www.google.com/search?sca_esv=1aa2181320e8cba3&sxsrf=ANbL-n6O9xd0wrwde5k8Vc5V10_5Zk5Ljw:1781373694204&si=AL3DRZEsmMGCryMMFSHJ3StBhOdZ2-6yYkXd_doETEE1OR-qOWW7Jan7UtVdwbzfbEWFW6l9wLrC17M89AlI3gBLKH_H4o-AZgJziBsKcJ-jrPKP_vuXb7kyFfoOJhs5rnJbgNXtuHfebMebmQiyjVsewNeb-BFfQw%3D%3D&q=The+Italian+Pantry+Reviews&sa=X&ved=2ahUKEwjF_ISS5oSVAxWLS2wGHXkRLz4Q0bkNegQIOxAF&biw=1536&bih=730&dpr=1.25');
