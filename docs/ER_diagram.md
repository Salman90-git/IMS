# StockRoom — Entity-Relationship (ER) Diagram & Schema Evolution

## 1. Entity-Relationship Diagram (All 15 InnoDB Tables)

Includes the 14 core tables (`schema.sql`) plus all columns and tables added in migrations `001` (`DailyLowStockSnapshots`), `002` (`Users` approval workflow), and `003` (`Users.customer_id`, `Customers.email` unique, `SalesOrders.channel` & `placed_by_user_id`).

```mermaid
erDiagram
    Categories ||--o{ Products : categorizes
    Suppliers ||--o{ Products : supplies
    Suppliers ||--o{ PurchaseOrders : fulfills

    Warehouses ||--o{ Inventory : stores
    Warehouses ||--o{ Users : assigns_staff
    Warehouses ||--o{ PurchaseOrders : receives_into
    Warehouses ||--o{ SalesOrders : ships_from
    Warehouses ||--o{ StockMovements : records_in
    Warehouses ||--o{ Alerts : monitors
    Warehouses ||--o{ DailyLowStockSnapshots : summarizes

    Products ||--o{ Inventory : stocked_as
    Products ||--o{ PurchaseOrderItems : ordered_in
    Products ||--o{ SalesOrderItems : sold_in
    Products ||--o{ StockMovements : tracks
    Products ||--o{ Alerts : triggers

    Customers ||--o{ SalesOrders : places
    Customers ||--o| Users : linked_account

    Users ||--o{ Users : reviewed_by
    Users ||--o{ PurchaseOrders : created_by
    Users ||--o{ SalesOrders : "created_by / placed_by_user_id"
    Users ||--o{ StockMovements : created_by

    PurchaseOrders ||--|{ PurchaseOrderItems : contains
    SalesOrders ||--|{ SalesOrderItems : contains

    Categories {
        INT category_id PK
        VARCHAR category_name UK
        VARCHAR description
        DATETIME created_at
    }

    Suppliers {
        INT supplier_id PK
        VARCHAR supplier_name UK
        VARCHAR contact_person
        VARCHAR email
        VARCHAR phone
        VARCHAR address
        TINYINT is_active
        DATETIME created_at
    }

    Warehouses {
        INT warehouse_id PK
        VARCHAR warehouse_name UK
        VARCHAR city
        VARCHAR address
        TINYINT is_active
        DATETIME created_at
    }

    Customers {
        INT customer_id PK
        VARCHAR customer_name
        VARCHAR contact_person
        VARCHAR email UK "lowercased unique (003)"
        VARCHAR phone
        VARCHAR address
        TINYINT is_active
        DATETIME created_at
    }

    Users {
        INT user_id PK
        VARCHAR username UK
        VARCHAR email UK
        VARCHAR password_hash
        VARCHAR full_name
        ENUM role "admin|manager|warehouse_staff|viewer|customer"
        INT assigned_warehouse_id FK
        INT customer_id FK "NULL for staff, NOT NULL for customer (003)"
        TINYINT is_active
        ENUM approval_status "pending|approved|rejected (002)"
        ENUM requested_role "manager|warehouse_staff|viewer (002)"
        INT reviewed_by FK "self FK to Users (002)"
        DATETIME reviewed_at
        VARCHAR rejection_reason
        DATETIME created_at
        DATETIME updated_at
    }

    Products {
        INT product_id PK
        VARCHAR sku UK
        VARCHAR product_name
        INT category_id FK
        INT supplier_id FK
        DECIMAL cost_price
        DECIMAL selling_price "CHECK >= cost_price"
        INT reorder_level
        TINYINT is_active
        DATETIME created_at
        DATETIME updated_at
    }

    Inventory {
        INT inventory_id PK
        INT product_id FK "UNIQUE(product_id, warehouse_id)"
        INT warehouse_id FK
        INT quantity_on_hand "CHECK >= 0"
        DATETIME updated_at
    }

    PurchaseOrders {
        INT po_id PK
        VARCHAR po_number UK
        INT supplier_id FK
        INT warehouse_id FK
        DATE order_date
        ENUM status "Pending|Received|Cancelled"
        INT created_by FK
        DATETIME received_at
        DATETIME created_at
    }

    PurchaseOrderItems {
        INT po_item_id PK
        INT po_id FK "UNIQUE(po_id, product_id)"
        INT product_id FK
        INT quantity "CHECK > 0"
        DECIMAL unit_cost "CHECK >= 0"
    }

    SalesOrders {
        INT so_id PK
        VARCHAR so_number UK
        INT customer_id FK
        INT warehouse_id FK
        DATE order_date
        ENUM status "Draft|Confirmed|Cancelled"
        ENUM channel "staff|online (003)"
        INT created_by FK
        INT placed_by_user_id FK "customer portal user (003)"
        DATETIME confirmed_at
        DATETIME created_at
    }

    SalesOrderItems {
        INT so_item_id PK
        INT so_id FK "UNIQUE(so_id, product_id)"
        INT product_id FK
        INT quantity "CHECK > 0"
        DECIMAL unit_price "CHECK >= 0"
    }

    StockMovements {
        BIGINT movement_id PK
        INT product_id FK
        INT warehouse_id FK
        ENUM movement_type "PO_RECEIPT|SALE|SALE_CANCELLED|TRANSFER_OUT|TRANSFER_IN|ADJUSTMENT"
        INT quantity_change "CHECK <> 0"
        VARCHAR reference_type
        INT reference_id
        VARCHAR reason
        INT created_by FK
        DATETIME created_at
    }

    Alerts {
        INT alert_id PK
        INT product_id FK
        INT warehouse_id FK
        INT current_quantity
        INT reorder_level
        ENUM alert_status "OPEN|RESOLVED"
        DATETIME created_at
        DATETIME resolved_at
    }

    DailyLowStockSnapshots {
        INT snapshot_id PK
        DATE snapshot_date "UNIQUE(snapshot_date, warehouse_id)"
        INT warehouse_id FK
        INT open_alert_count
        DATETIME created_at
    }

    AuditLog {
        BIGINT audit_id PK "Composite PK (audit_id, changed_at) for RANGE partition"
        VARCHAR table_name
        VARCHAR record_id
        ENUM action "INSERT|UPDATE|DELETE"
        JSON old_values
        JSON new_values
        INT changed_by_user_id "No FK intentionally"
        VARCHAR changed_by_username
        DATETIME changed_at PK
    }
```

---

## 2. Cardinality & Key Constraint Highlights
- **`Inventory` (M:N Resolution):** Bridges `Products` and `Warehouses` via composite `UNIQUE(product_id, warehouse_id)` and `CHECK (quantity_on_hand >= 0)`.
- **`PurchaseOrderItems` & `SalesOrderItems`:** Resolve M:N relationships between orders and products (`UNIQUE(po_id, product_id)` and `UNIQUE(so_id, product_id)`), freezing historical `unit_cost` / `unit_price`.
- **`Users` ↔ `Customers` (`003`):** Nullable `Users.customer_id` (`ON DELETE RESTRICT`) with `trg_users_before_insert` / `trg_users_before_update` guaranteeing `role = 'customer' ↔ customer_id IS NOT NULL` (MySQL 8 forbids `CHECK` constraints directly on FK-referenced columns).
- **`Users` ↔ `Users` (`002`):** Self-referencing `reviewed_by` FK (`ON DELETE SET NULL`) links each approved/rejected registration back to the approving administrator.
- **`SalesOrders` attribution (`003`):** `channel` distinguishes `'staff'` vs. `'online'` portal orders, while `placed_by_user_id` records the customer login distinct from staff confirmation.
- **`Customers` uniqueness (`003`):** Dropped `uq_customers_name` (so two real people can share the same name) and enforced `uq_customers_email` with lowercased emails.
- **`AuditLog` (`schema.sql` + `001`):** Intentionally unlinked by foreign keys so logs outlive deletions and InnoDB supports `PARTITION BY RANGE (YEAR(changed_at))` using composite `PRIMARY KEY (audit_id, changed_at)`.
