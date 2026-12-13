-- ============================================================================
-- StockRoom Inventory & Warehouse Management System
-- Core Schema (14 InnoDB tables with PK, FK, UNIQUE, CHECK, NOT NULL)
-- Target: MySQL 8.x
-- ============================================================================

CREATE DATABASE IF NOT EXISTS stockroom_ims
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE stockroom_ims;

-- 1. Categories
CREATE TABLE IF NOT EXISTS Categories (
  category_id   INT AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(80) NOT NULL,
  description   VARCHAR(255) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_categories_name UNIQUE (category_name)
) ENGINE=InnoDB;

-- 2. Suppliers
CREATE TABLE IF NOT EXISTS Suppliers (
  supplier_id    INT AUTO_INCREMENT PRIMARY KEY,
  supplier_name  VARCHAR(120) NOT NULL,
  contact_person VARCHAR(100) NULL,
  email          VARCHAR(120) NULL,
  phone          VARCHAR(30) NULL,
  address        VARCHAR(255) NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_suppliers_name UNIQUE (supplier_name)
) ENGINE=InnoDB;

-- 3. Warehouses
CREATE TABLE IF NOT EXISTS Warehouses (
  warehouse_id   INT AUTO_INCREMENT PRIMARY KEY,
  warehouse_name VARCHAR(100) NOT NULL,
  city           VARCHAR(80) NOT NULL,
  address        VARCHAR(255) NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_warehouses_name UNIQUE (warehouse_name)
) ENGINE=InnoDB;

-- 4. Users
CREATE TABLE IF NOT EXISTS Users (
  user_id               INT AUTO_INCREMENT PRIMARY KEY,
  username              VARCHAR(60) NOT NULL,
  email                 VARCHAR(120) NOT NULL,
  password_hash         VARCHAR(255) NOT NULL,
  full_name             VARCHAR(120) NOT NULL,
  role                  ENUM('admin', 'manager', 'warehouse_staff', 'viewer') NOT NULL,
  assigned_warehouse_id INT NULL,
  is_active             TINYINT(1) NOT NULL DEFAULT 1,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_users_username UNIQUE (username),
  CONSTRAINT uq_users_email UNIQUE (email),
  CONSTRAINT fk_users_warehouse FOREIGN KEY (assigned_warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 5. Products
CREATE TABLE IF NOT EXISTS Products (
  product_id    INT AUTO_INCREMENT PRIMARY KEY,
  sku           VARCHAR(40) NOT NULL,
  product_name  VARCHAR(150) NOT NULL,
  category_id   INT NOT NULL,
  supplier_id   INT NULL,
  cost_price    DECIMAL(12, 2) NOT NULL,
  selling_price DECIMAL(12, 2) NOT NULL,
  reorder_level INT NOT NULL DEFAULT 20,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_products_sku UNIQUE (sku),
  CONSTRAINT chk_products_cost CHECK (cost_price >= 0),
  CONSTRAINT chk_products_price CHECK (selling_price >= cost_price),
  CONSTRAINT chk_products_reorder CHECK (reorder_level >= 0),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id)
    REFERENCES Categories(category_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_products_supplier FOREIGN KEY (supplier_id)
    REFERENCES Suppliers(supplier_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 6. Inventory (per-product, per-warehouse stock)
CREATE TABLE IF NOT EXISTS Inventory (
  inventory_id     INT AUTO_INCREMENT PRIMARY KEY,
  product_id       INT NOT NULL,
  warehouse_id     INT NOT NULL,
  quantity_on_hand INT NOT NULL DEFAULT 0,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_inventory_prod_wh UNIQUE (product_id, warehouse_id),
  CONSTRAINT chk_inventory_qty CHECK (quantity_on_hand >= 0),
  CONSTRAINT fk_inventory_product FOREIGN KEY (product_id)
    REFERENCES Products(product_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_inventory_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 7. Customers
CREATE TABLE IF NOT EXISTS Customers (
  customer_id    INT AUTO_INCREMENT PRIMARY KEY,
  customer_name  VARCHAR(120) NOT NULL,
  contact_person VARCHAR(100) NULL,
  email          VARCHAR(120) NULL,
  phone          VARCHAR(30) NULL,
  address        VARCHAR(255) NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_customers_name UNIQUE (customer_name)
) ENGINE=InnoDB;

-- 8. PurchaseOrders
CREATE TABLE IF NOT EXISTS PurchaseOrders (
  po_id        INT AUTO_INCREMENT PRIMARY KEY,
  po_number    VARCHAR(30) NOT NULL,
  supplier_id  INT NOT NULL,
  warehouse_id INT NOT NULL,
  order_date   DATE NOT NULL,
  status       ENUM('Pending', 'Received', 'Cancelled') NOT NULL DEFAULT 'Pending',
  created_by   INT NULL,
  received_at  DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_po_number UNIQUE (po_number),
  CONSTRAINT fk_po_supplier FOREIGN KEY (supplier_id)
    REFERENCES Suppliers(supplier_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_po_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_po_user FOREIGN KEY (created_by)
    REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 9. PurchaseOrderItems
CREATE TABLE IF NOT EXISTS PurchaseOrderItems (
  po_item_id INT AUTO_INCREMENT PRIMARY KEY,
  po_id      INT NOT NULL,
  product_id INT NOT NULL,
  quantity   INT NOT NULL,
  unit_cost  DECIMAL(12, 2) NOT NULL,
  CONSTRAINT uq_po_item UNIQUE (po_id, product_id),
  CONSTRAINT chk_po_item_qty CHECK (quantity > 0),
  CONSTRAINT chk_po_item_cost CHECK (unit_cost >= 0),
  CONSTRAINT fk_poi_po FOREIGN KEY (po_id)
    REFERENCES PurchaseOrders(po_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_poi_product FOREIGN KEY (product_id)
    REFERENCES Products(product_id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 10. SalesOrders
CREATE TABLE IF NOT EXISTS SalesOrders (
  so_id        INT AUTO_INCREMENT PRIMARY KEY,
  so_number    VARCHAR(30) NOT NULL,
  customer_id  INT NOT NULL,
  warehouse_id INT NOT NULL,
  order_date   DATE NOT NULL,
  status       ENUM('Draft', 'Confirmed', 'Cancelled') NOT NULL DEFAULT 'Draft',
  created_by   INT NULL,
  confirmed_at DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_so_number UNIQUE (so_number),
  CONSTRAINT fk_so_customer FOREIGN KEY (customer_id)
    REFERENCES Customers(customer_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_so_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_so_user FOREIGN KEY (created_by)
    REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 11. SalesOrderItems
CREATE TABLE IF NOT EXISTS SalesOrderItems (
  so_item_id INT AUTO_INCREMENT PRIMARY KEY,
  so_id      INT NOT NULL,
  product_id INT NOT NULL,
  quantity   INT NOT NULL,
  unit_price DECIMAL(12, 2) NOT NULL,
  CONSTRAINT uq_so_item UNIQUE (so_id, product_id),
  CONSTRAINT chk_so_item_qty CHECK (quantity > 0),
  CONSTRAINT chk_so_item_price CHECK (unit_price >= 0),
  CONSTRAINT fk_soi_so FOREIGN KEY (so_id)
    REFERENCES SalesOrders(so_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_soi_product FOREIGN KEY (product_id)
    REFERENCES Products(product_id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 12. StockMovements (append-only inventory ledger)
CREATE TABLE IF NOT EXISTS StockMovements (
  movement_id     BIGINT AUTO_INCREMENT PRIMARY KEY,
  product_id      INT NOT NULL,
  warehouse_id    INT NOT NULL,
  movement_type   ENUM('PO_RECEIPT', 'SALE', 'SALE_CANCELLED', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT') NOT NULL,
  quantity_change INT NOT NULL,
  reference_type  VARCHAR(30) NULL,
  reference_id    INT NULL,
  reason          VARCHAR(255) NULL,
  created_by      INT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_movement_nonzero CHECK (quantity_change <> 0),
  CONSTRAINT fk_sm_product FOREIGN KEY (product_id)
    REFERENCES Products(product_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_sm_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_sm_user FOREIGN KEY (created_by)
    REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 13. Alerts (low-stock alerts per product + warehouse)
CREATE TABLE IF NOT EXISTS Alerts (
  alert_id         INT AUTO_INCREMENT PRIMARY KEY,
  product_id       INT NOT NULL,
  warehouse_id     INT NOT NULL,
  current_quantity INT NOT NULL,
  reorder_level    INT NOT NULL,
  alert_status     ENUM('OPEN', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at      DATETIME NULL,
  CONSTRAINT fk_alerts_product FOREIGN KEY (product_id)
    REFERENCES Products(product_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_alerts_warehouse FOREIGN KEY (warehouse_id)
    REFERENCES Warehouses(warehouse_id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 14. AuditLog (JSON before/after trail; no FKs so logs survive deletions and allow partitioning)
CREATE TABLE IF NOT EXISTS AuditLog (
  audit_id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  table_name          VARCHAR(64) NOT NULL,
  record_id           VARCHAR(64) NOT NULL,
  action              ENUM('INSERT', 'UPDATE', 'DELETE') NOT NULL,
  old_values          JSON NULL,
  new_values          JSON NULL,
  changed_by_user_id  INT NULL,
  changed_by_username VARCHAR(64) NULL,
  changed_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
