# StockRoom frontend (React + Vite)

    npm install
    npm run dev      # http://localhost:5173

`.env`: VITE_DEMO=true runs on in-memory sample data (sign in as admin, manager, staff or viewer).
Set VITE_DEMO=false to use Flask; Vite proxies /api to http://127.0.0.1:5000.

## Screens by role
- Viewer (read only): dashboard, products, stock movements, purchase and sales orders, reports + CSV export
- Warehouse staff: + alerts, stock transfers, stock adjustments, sales orders
- Manager: + purchase orders, add/edit products
- Admin: + users, audit log

## API the frontend expects (src/api.js)
POST /auth/login|logout, GET /auth/me, GET /dashboard, GET|POST /products, PUT /products/<id>,
GET /alerts, POST /alerts/<id>/resolve, GET /movements, GET /warehouses, GET /parties/<purchase|sales>,
GET|POST /orders/<kind>, POST /orders/<kind>/<id>/<receive|confirm|cancel>,
POST /stock/transfer, POST /stock/adjust, GET /reports, GET /audit-log, GET|POST /users, PUT /users/<id>.
Errors must be JSON {"error": "..."} with a 4xx status (map MySQL SIGNAL 45000 messages with friendly_db_error).
