-- ============================================================================
-- Migration 005: Safe Admin Onboarding & Last-Admin Protection
--   1. Stored procedure setup_first_admin(): atomically creates the very first
--      approved active admin ONLY when zero approved active admins exist. Uses
--      GET_LOCK + START TRANSACTION + SELECT ... FOR UPDATE so two concurrent
--      setup requests cannot deadlock on an empty gap or both succeed.
--   2. trg_users_before_update: preserves the customer <-> customer_id check
--      from migration 003 AND prevents deactivating/demoting the last active
--      approved admin.
--   3. trg_users_before_delete: prevents deleting the last active approved admin.
-- ============================================================================

USE stockroom_ims;

DROP PROCEDURE IF EXISTS setup_first_admin;
DROP TRIGGER IF EXISTS trg_users_before_update;
DROP TRIGGER IF EXISTS trg_users_before_delete;

DELIMITER $$

CREATE PROCEDURE setup_first_admin(
  IN  p_full_name     VARCHAR(120),
  IN  p_username      VARCHAR(60),
  IN  p_email         VARCHAR(120),
  IN  p_password_hash VARCHAR(255),
  OUT p_user_id       INT
)
BEGIN
  DECLARE v_lock_ok INT DEFAULT 0;
  DECLARE v_admin_count INT DEFAULT 0;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    IF v_lock_ok = 1 THEN
      DO RELEASE_LOCK('stockroom_first_admin_setup');
    END IF;
    RESIGNAL;
  END;

  -- Serialize concurrent first-run setup calls cleanly before locking rows
  SELECT GET_LOCK('stockroom_first_admin_setup', 10) INTO v_lock_ok;
  IF v_lock_ok <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Could not acquire setup lock. Please try again.';
  END IF;

  START TRANSACTION;

  SELECT COUNT(*) INTO v_admin_count
  FROM Users
  WHERE role = 'admin'
    AND approval_status = 'approved'
    AND is_active = 1
  FOR UPDATE;

  IF v_admin_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Initial admin setup is already complete.';
  END IF;

  INSERT INTO Users (
    username, email, password_hash, full_name, role,
    assigned_warehouse_id, customer_id, is_active, approval_status
  ) VALUES (
    TRIM(p_username), LOWER(TRIM(p_email)), p_password_hash, TRIM(p_full_name), 'admin',
    NULL, NULL, 1, 'approved'
  );

  SET p_user_id = LAST_INSERT_ID();
  COMMIT;

  IF v_lock_ok = 1 THEN
    DO RELEASE_LOCK('stockroom_first_admin_setup');
  END IF;
END$$

CREATE TRIGGER trg_users_before_update
BEFORE UPDATE ON Users
FOR EACH ROW
BEGIN
  DECLARE v_other_admins INT DEFAULT 0;

  -- Preserve customer <-> customer_id invariant from migration 003
  IF NEW.role = 'customer' AND NEW.customer_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A customer user must be linked to a Customers record.';
  END IF;
  IF NEW.role <> 'customer' AND NEW.customer_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Staff users cannot be linked to a customer_id.';
  END IF;

  -- Last-admin guard: block demoting, un-approving, or deactivating the last active approved admin
  IF OLD.role = 'admin'
     AND OLD.approval_status = 'approved'
     AND OLD.is_active = 1
     AND (NEW.role <> 'admin' OR NEW.approval_status <> 'approved' OR NEW.is_active <> 1) THEN
    SELECT COUNT(*) INTO v_other_admins
    FROM Users
    WHERE role = 'admin'
      AND approval_status = 'approved'
      AND is_active = 1
      AND user_id <> OLD.user_id;

    IF v_other_admins = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot deactivate or demote the last active admin.';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_users_before_delete
BEFORE DELETE ON Users
FOR EACH ROW
BEGIN
  DECLARE v_other_admins INT DEFAULT 0;

  IF OLD.role = 'admin'
     AND OLD.approval_status = 'approved'
     AND OLD.is_active = 1 THEN
    SELECT COUNT(*) INTO v_other_admins
    FROM Users
    WHERE role = 'admin'
      AND approval_status = 'approved'
      AND is_active = 1
      AND user_id <> OLD.user_id;

    IF v_other_admins = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot delete the last active admin.';
    END IF;
  END IF;
END$$

DELIMITER ;
