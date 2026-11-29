CREATE TABLE imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  format TEXT NOT NULL,
  rows_read INTEGER NOT NULL,
  rows_ok INTEGER NOT NULL,
  rows_skipped INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  sold_on TEXT NOT NULL,
  month TEXT NOT NULL,
  product TEXT NOT NULL,
  category TEXT NOT NULL,
  region TEXT NOT NULL,
  seller TEXT NOT NULL,
  units INTEGER NOT NULL,
  unit_price REAL NOT NULL
);
CREATE INDEX idx_sales_sold_on ON sales(sold_on);
CREATE INDEX idx_sales_month ON sales(month);
CREATE INDEX idx_sales_category ON sales(category);
CREATE INDEX idx_sales_region ON sales(region);
