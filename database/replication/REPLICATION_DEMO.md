# Primary-Replica Replication Demo (MySQL 8.0 GTID)

## 1. Start Primary & Replica Containers
```powershell
cd D:\IMS\database\replication
docker compose -f docker-compose.replication.yml up -d
```

## 2. Point Replica to Primary (GTID Auto-Positioning)
```powershell
docker exec stockroom-replica mysql -uroot -prootpassword -e "
CHANGE REPLICATION SOURCE TO
  SOURCE_HOST='mysql-primary',
  SOURCE_PORT=3306,
  SOURCE_USER='repl_user',
  SOURCE_PASSWORD='repl_password',
  SOURCE_AUTO_POSITION=1,
  GET_SOURCE_PUBLIC_KEY=1;
START REPLICA;
SHOW REPLICA STATUS\G"
```
Confirm both `Replica_IO_Running: Yes` and `Replica_SQL_Running: Yes`.

## 3. What to Show in the Viva
1. **Verify Read-Only Protection on Replica:**
   ```powershell
   docker exec stockroom-replica mysql -uroot -prootpassword -e "USE stockroom_ims; INSERT INTO Categories (category_name) VALUES ('ShouldFail');"
   ```
   Fails with `ERROR 1290 (HY000): The MySQL server is running with the --super-read-only option`.
2. **Execute a Write Transaction on Primary:**
   ```powershell
   docker exec stockroom-primary mysql -uroot -prootpassword -e "USE stockroom_ims; CALL adjust_stock(1, 1, 5, 'Replication viva test', 1);"
   ```
3. **Verify Immediate Propagation on Replica:**
   ```powershell
   docker exec stockroom-replica mysql -uroot -prootpassword -e "USE stockroom_ims; SELECT movement_id, movement_type, quantity_change, reason FROM StockMovements ORDER BY movement_id DESC LIMIT 3;"
   ```
   The new `ADJUSTMENT` row appears immediately on the replica via GTID binary-log streaming!

## 4. Tear Down
```powershell
docker compose -f docker-compose.replication.yml down -v
```
