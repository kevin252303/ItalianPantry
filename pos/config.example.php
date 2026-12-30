<?php
/**
 * The Italian Pantry POS - Sample Configuration
 *
 * SETUP ON GODADDY:
 * 1. Copy this file to pos/config.php (do NOT commit config.php to Git).
 * 2. Fill in the MySQL database details from cPanel -> MySQL Databases.
 * 3. Import pos/schema.sql once via cPanel -> phpMyAdmin.
 * 4. Open https://theitalianpantry.in/pos/ to create the initial Admin login.
 */

return [
    'db_host' => 'localhost',
    'db_name' => 'your_cpanel_pos_db',
    'db_user' => 'your_cpanel_db_user',
    'db_pass' => 'your_strong_db_password',
    'db_charset' => 'utf8mb4',

    'timezone' => 'Asia/Kolkata',
    'session_name' => 'TIP_POS_SESSION',
    'session_lifetime' => 43200, // 12 hours

    // Optional: set to true in production once HTTPS is confirmed working
    'force_secure_cookie' => false,
];
