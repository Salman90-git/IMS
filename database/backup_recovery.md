# StockRoom Backup & Recovery Runbook (MySQL 8.x)

## 1. Logical Backup (Consistent InnoDB Snapshot)
Use `--single-transaction` so InnoDB takes a consistent MVCC snapshot without locking tables for reads, and include routines, triggers, and events:

```bash
mysqldump -u root -p \
  --single-transaction \
  --routines \
  --triggers \
  --events \
  --databases stockroom_ims > stockroom_backup_$(date +%F).sql
```

On Windows PowerShell:
```powershell
$date = Get-Date -Format "yyyy-MM-dd"
D:\SQL_files\bin\mysqldump.exe -u root -p --single-transaction --routines --triggers --events --databases stockroom_ims > "stockroom_backup_$date.sql"
```

## 2. Full Restore
```powershell
D:\SQL_files\bin\mysql.exe -u root -p < "stockroom_backup_2026-12-11.sql"
```

## 3. Point-in-Time Recovery (Binary Log)
Ensure binary logging is enabled (`log_bin = ON`, `binlog_format = ROW`):
```sql
SHOW VARIABLES LIKE 'log_bin';
SHOW BINARY LOGS;
```
Replay transactions up to a timestamp just before an accidental `DELETE` or `DROP`:
```powershell
D:\SQL_files\bin\mysqlbinlog.exe --stop-datetime="2026-12-11 22:00:00" binlog.000001 | D:\SQL_files\bin\mysql.exe -u root -p
```

## 4. Verification Checklist After Recovery
1. Verify row counts across `Products`, `Inventory`, `PurchaseOrders`, `SalesOrders`, `StockMovements`, and `AuditLog`.
2. Verify triggers and procedures exist: `SHOW TRIGGERS FROM stockroom_ims;` and `SHOW PROCEDURE STATUS WHERE Db = 'stockroom_ims';`.
3. Run `database/test_triggers_procedures.sql` on a staging copy.
