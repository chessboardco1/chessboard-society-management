-- Rules the database enforces itself, whatever the application does.

-- ── One live row where the business allows only one ──
CREATE UNIQUE INDEX "one_current_owner_per_flat" ON "Owner" ("flatId") WHERE "endedOn" IS NULL;
CREATE UNIQUE INDEX "one_monthly_bill_per_flat_period" ON "MaintenanceBill" ("flatId", "period") WHERE "kind" = 'MONTHLY' AND "cancelledOn" IS NULL;
CREATE UNIQUE INDEX "one_late_fee_per_bill" ON "MaintenanceBill" ("parentBillId") WHERE "kind" = 'LATE_FEE' AND "cancelledOn" IS NULL;
CREATE UNIQUE INDEX "one_opening_bill_per_flat" ON "MaintenanceBill" ("flatId") WHERE "kind" = 'OPENING' AND "cancelledOn" IS NULL;
CREATE UNIQUE INDEX "one_live_reference_per_flat" ON "Payment" ("flatId", "referenceNorm") WHERE "status" = 'VERIFIED' AND "referenceNorm" IS NOT NULL;
CREATE UNIQUE INDEX "one_active_registration" ON "Vehicle" ("buildingId", "regNorm") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "one_slot_per_vehicle" ON "ParkingAllocation" ("vehicleId") WHERE "endedOn" IS NULL AND "vehicleId" IS NOT NULL;
CREATE UNIQUE INDEX "one_default_account" ON "BankAccount" ("buildingId") WHERE "isDefault";

-- ── Amounts make sense ──
ALTER TABLE "MaintenanceBill" ADD CONSTRAINT "bill_total_positive" CHECK ("total" > 0);
ALTER TABLE "BillItem" ADD CONSTRAINT "bill_item_positive" CHECK ("amount" > 0);
ALTER TABLE "MaintenanceRule" ADD CONSTRAINT "rule_not_negative" CHECK ("amount" >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT "payment_positive" CHECK ("amount" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT "receipt_has_account" CHECK (("kind" = 'RECEIPT') = ("accountId" IS NOT NULL));
ALTER TABLE "Payment" ADD CONSTRAINT "payment_reversal_complete" CHECK (("status" = 'REVERSED') = ("reversedOn" IS NOT NULL));
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "allocation_positive" CHECK ("amount" > 0);
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "submission_positive" CHECK ("amount" > 0);
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "verified_has_payment" CHECK (("status" = 'VERIFIED') = ("paymentId" IS NOT NULL));
ALTER TABLE "Expense" ADD CONSTRAINT "expense_positive" CHECK ("amount" > 0);
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "expense_payment_positive" CHECK ("amount" > 0);
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "txn_not_zero" CHECK ("amount" <> 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "ledger_one_side" CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" = 0) <> ("credit" = 0)));
ALTER TABLE "ParkingSlot" ADD CONSTRAINT "slot_capacity" CHECK ("capacity" >= 1);

-- ── Books are append-only ──
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: post a reversal instead', TG_OP, TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['LedgerEntry','FinancialTransaction','AuditLog','BillItem','Receipt','ExpenseApproval','VehicleEvent','MonthlyReport'] LOOP
    EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['MaintenanceBill','Payment','PaymentAllocation','PaymentSubmission','Expense','ExpensePayment','Owner','Vehicle','ParkingAllocation','Flat','Floor','Building','BankAccount'] LOOP
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
  END LOOP;
END $$;

-- ── Money columns never change once written ──
CREATE FUNCTION freeze_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."amount", NEW."flatId", NEW."paymentDate", NEW."kind", NEW."buildingId") IS DISTINCT FROM (OLD."amount", OLD."flatId", OLD."paymentDate", OLD."kind", OLD."buildingId")
     OR NEW."accountId" IS DISTINCT FROM OLD."accountId"
     OR (OLD."status" = 'REVERSED' AND NEW."status" <> 'REVERSED') THEN
    RAISE EXCEPTION 'A verified payment cannot be altered: reverse it and record it again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER frozen_money BEFORE UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION freeze_payment();

CREATE FUNCTION freeze_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."total", NEW."flatId", NEW."period", NEW."kind", NEW."billDate") IS DISTINCT FROM (OLD."total", OLD."flatId", OLD."period", OLD."kind", OLD."billDate")
     OR (OLD."cancelledOn" IS NOT NULL AND NEW."cancelledOn" IS DISTINCT FROM OLD."cancelledOn") THEN
    RAISE EXCEPTION 'An issued bill cannot be altered: cancel it and bill again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER frozen_money BEFORE UPDATE ON "MaintenanceBill" FOR EACH ROW EXECUTE FUNCTION freeze_bill();

CREATE FUNCTION freeze_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" IN ('APPROVED','PAID','REVERSED') AND (
       (NEW."amount", NEW."expenseDate", NEW."number") IS DISTINCT FROM (OLD."amount", OLD."expenseDate", OLD."number")
       OR NEW."status" IN ('PENDING_APPROVAL','REJECTED')
       OR (OLD."status" = 'REVERSED' AND NEW."status" <> 'REVERSED')) THEN
    RAISE EXCEPTION 'An approved expense cannot be altered: reverse it and enter it again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER frozen_money BEFORE UPDATE ON "Expense" FOR EACH ROW EXECUTE FUNCTION freeze_expense();

CREATE FUNCTION freeze_expense_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."amount", NEW."accountId", NEW."paidOn", NEW."expenseId") IS DISTINCT FROM (OLD."amount", OLD."accountId", OLD."paidOn", OLD."expenseId")
     OR (OLD."reversedOn" IS NOT NULL AND NEW."reversedOn" IS DISTINCT FROM OLD."reversedOn") THEN
    RAISE EXCEPTION 'An expense payment cannot be altered: reverse it' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER frozen_money BEFORE UPDATE ON "ExpensePayment" FOR EACH ROW EXECUTE FUNCTION freeze_expense_payment();

-- ── A payment cannot settle more than it is worth, nor a bill be settled beyond its total ──
CREATE FUNCTION check_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p "Payment"; b "MaintenanceBill"; used numeric; settled numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW."amount", NEW."paymentId", NEW."billId", NEW."effectiveOn") IS DISTINCT FROM (OLD."amount", OLD."paymentId", OLD."billId", OLD."effectiveOn")
       OR (OLD."releasedOn" IS NOT NULL AND NEW."releasedOn" IS DISTINCT FROM OLD."releasedOn") THEN
      RAISE EXCEPTION 'An allocation can only be released' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."releasedOn" IS NOT NULL THEN RETURN NEW; END IF;
  SELECT * INTO p FROM "Payment" WHERE "id" = NEW."paymentId" FOR UPDATE;
  SELECT * INTO b FROM "MaintenanceBill" WHERE "id" = NEW."billId" FOR UPDATE;
  IF p."flatId" <> b."flatId" THEN RAISE EXCEPTION 'Payment and bill belong to different flats' USING ERRCODE = 'check_violation'; END IF;
  IF p."status" <> 'VERIFIED' OR b."cancelledOn" IS NOT NULL THEN RAISE EXCEPTION 'Payment or bill is no longer live' USING ERRCODE = 'check_violation'; END IF;
  SELECT COALESCE(SUM("amount"),0) INTO used FROM "PaymentAllocation" WHERE "paymentId" = NEW."paymentId" AND "releasedOn" IS NULL;
  SELECT COALESCE(SUM("amount"),0) INTO settled FROM "PaymentAllocation" WHERE "billId" = NEW."billId" AND "releasedOn" IS NULL;
  IF used + NEW."amount" > p."amount" THEN RAISE EXCEPTION 'Payment is over-allocated' USING ERRCODE = 'check_violation'; END IF;
  IF settled + NEW."amount" > b."total" THEN RAISE EXCEPTION 'Bill is over-settled' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON "PaymentAllocation" FOR EACH ROW EXECUTE FUNCTION check_allocation();

-- ── A parking slot holds no more live allocations than its capacity ──
CREATE FUNCTION check_slot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cap int; n int;
BEGIN
  IF NEW."endedOn" IS NOT NULL THEN RETURN NEW; END IF;
  SELECT "capacity" INTO cap FROM "ParkingSlot" WHERE "id" = NEW."slotId" FOR UPDATE;
  SELECT count(*) INTO n FROM "ParkingAllocation" WHERE "slotId" = NEW."slotId" AND "endedOn" IS NULL AND "id" <> NEW."id";
  IF n + 1 > cap THEN RAISE EXCEPTION 'Parking slot is full' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON "ParkingAllocation" FOR EACH ROW EXECUTE FUNCTION check_slot();
