-- ============================================================================
-- Migration 002: User Self-Registration & Admin Approval Workflow
--   1. Extends Users with approval_status, requested_role, reviewed_by,
--      reviewed_at, and rejection_reason (existing seeded users default to 'approved').
--   2. Adds AuditLog triggers on Users (excluding password_hash for security) so
--      registrations, approvals, rejections, and role edits are fully audited.
--   3. Adds ACID stored procedures approve_user() and reject_user().
-- ============================================================================

USE stockroom_ims;

-- 1. Extend Users table (preserving existing FK & CHECK constraints)
ALTER TABLE Users
  ADD COLUMN approval_status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'approved' AFTER is_active,
  ADD COLUMN requested_role ENUM('manager', 'warehouse_staff', 'viewer') NULL AFTER approval_status,
  ADD COLUMN reviewed_by INT NULL AFTER requested_role,
  ADD COLUMN reviewed_at DATETIME NULL AFTER reviewed_by,
  ADD COLUMN rejection_reason VARCHAR(255) NULL AFTER reviewed_at,
  ADD INDEX idx_users_approval (approval_status, created_at),
  ADD CONSTRAINT fk_users_reviewed_by FOREIGN KEY (reviewed_by)
    REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. AuditLog triggers on Users (never write password_hash to AuditLog)
DROP TRIGGER IF EXISTS trg_users_after_insert;
DROP TRIGGER IF EXISTS trg_users_after_update;

DELIMITER $$

CREATE TRIGGER trg_users_after_insert
AFTER INSERT ON Users
FOR EACH ROW
BEGIN
  INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
  VALUES (
    'Users',
    NEW.username,
    'INSERT',
    NULL,
    JSON_OBJECT(
      'user_id', NEW.user_id,
      'username', NEW.username,
      'full_name', NEW.full_name,
      'role', NEW.role,
      'requested_role', NEW.requested_role,
      'assigned_warehouse_id', NEW.assigned_warehouse_id,
      'approval_status', NEW.approval_status,
      'is_active', NEW.is_active
    ),
    @current_user_id,
    COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(NEW.username USING utf8mb4))
  );
END$$

CREATE TRIGGER trg_users_after_update
AFTER UPDATE ON Users
FOR EACH ROW
BEGIN
  -- Log meaningful account changes (approval, rejection, role, warehouse, activation)
  IF OLD.approval_status <> NEW.approval_status
     OR OLD.role <> NEW.role
     OR COALESCE(OLD.assigned_warehouse_id, 0) <> COALESCE(NEW.assigned_warehouse_id, 0)
     OR OLD.is_active <> NEW.is_active
     OR OLD.full_name <> NEW.full_name
     OR OLD.email <> NEW.email THEN
    INSERT INTO AuditLog (table_name, record_id, action, old_values, new_values, changed_by_user_id, changed_by_username)
    VALUES (
      'Users',
      NEW.username,
      'UPDATE',
      JSON_OBJECT(
        'full_name', OLD.full_name,
        'email', OLD.email,
        'role', OLD.role,
        'assigned_warehouse_id', OLD.assigned_warehouse_id,
        'approval_status', OLD.approval_status,
        'is_active', OLD.is_active
      ),
      JSON_OBJECT(
        'full_name', NEW.full_name,
        'email', NEW.email,
        'role', NEW.role,
        'assigned_warehouse_id', NEW.assigned_warehouse_id,
        'approval_status', NEW.approval_status,
        'is_active', NEW.is_active,
        'rejection_reason', NEW.rejection_reason
      ),
      @current_user_id,
      COALESCE(CONVERT(@current_username USING utf8mb4), CONVERT(SUBSTRING_INDEX(USER(), '@', 1) USING utf8mb4))
    );
  END IF;
END$$

DELIMITER ;

-- 3. Stored Procedures: approve_user and reject_user
DROP PROCEDURE IF EXISTS approve_user;
DROP PROCEDURE IF EXISTS reject_user;

DELIMITER $$

CREATE PROCEDURE approve_user(
  IN p_user_id      INT,
  IN p_final_role   VARCHAR(20),
  IN p_warehouse_id INT,
  IN p_admin_id     INT
)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_admin_username VARCHAR(60);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_final_role NOT IN ('admin', 'manager', 'warehouse_staff', 'viewer') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid final role specified.';
  END IF;

  IF p_final_role = 'warehouse_staff' AND p_warehouse_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Warehouse staff must be assigned to a warehouse.';
  END IF;

  START TRANSACTION;

  -- Ensure @current_user_id / @current_username are populated even if called from SQL CLI
  IF @current_user_id IS NULL AND p_admin_id IS NOT NULL THEN
    SELECT username INTO v_admin_username FROM Users WHERE user_id = p_admin_id;
    SET @current_user_id = p_admin_id;
    SET @current_username = COALESCE(v_admin_username, 'admin');
  END IF;

  IF p_warehouse_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM Warehouses WHERE warehouse_id = p_warehouse_id AND is_active = 1) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Selected warehouse does not exist or is inactive.';
    END IF;
  END IF;

  SELECT approval_status INTO v_status
  FROM Users
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'User request not found.';
  END IF;

  IF v_status <> 'pending' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only pending user requests can be approved.';
  END IF;

  UPDATE Users
  SET role = p_final_role,
      assigned_warehouse_id = p_warehouse_id,
      approval_status = 'approved',
      is_active = 1,
      reviewed_by = p_admin_id,
      reviewed_at = NOW(),
      rejection_reason = NULL
  WHERE user_id = p_user_id;

  COMMIT;
END$$

CREATE PROCEDURE reject_user(
  IN p_user_id  INT,
  IN p_reason   VARCHAR(255),
  IN p_admin_id INT
)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_admin_username VARCHAR(60);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  IF @current_user_id IS NULL AND p_admin_id IS NOT NULL THEN
    SELECT username INTO v_admin_username FROM Users WHERE user_id = p_admin_id;
    SET @current_user_id = p_admin_id;
    SET @current_username = COALESCE(v_admin_username, 'admin');
  END IF;

  SELECT approval_status INTO v_status
  FROM Users
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'User request not found.';
  END IF;

  IF v_status <> 'pending' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only pending user requests can be rejected.';
  END IF;

  UPDATE Users
  SET approval_status = 'rejected',
      is_active = 0,
      reviewed_by = p_admin_id,
      reviewed_at = NOW(),
      rejection_reason = NULLIF(TRIM(p_reason), '')
  WHERE user_id = p_user_id;

  COMMIT;
END$$

DELIMITER ;
