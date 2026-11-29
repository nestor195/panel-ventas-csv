CREATE DATABASE IF NOT EXISTS panelventas CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE panelventas;
CREATE TABLE imports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  format VARCHAR(10) NOT NULL,
  rows_read INT NOT NULL,
  rows_ok INT NOT NULL,
  rows_skipped INT NOT NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB;
CREATE TABLE sales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  import_id INT NOT NULL,
  sold_on DATE NOT NULL,
  month CHAR(7) NOT NULL,
  product VARCHAR(190) NOT NULL,
  category VARCHAR(120) NOT NULL,
  region VARCHAR(120) NOT NULL,
  seller VARCHAR(120) NOT NULL,
  units INT NOT NULL,
  unit_price DECIMAL(14,2) NOT NULL,
  INDEX idx_sales_sold_on (sold_on),
  INDEX idx_sales_month (month),
  INDEX idx_sales_category (category),
  INDEX idx_sales_region (region),
  FOREIGN KEY (import_id) REFERENCES imports(id) ON DELETE CASCADE
) ENGINE=InnoDB;
