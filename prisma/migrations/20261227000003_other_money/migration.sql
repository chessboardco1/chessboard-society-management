-- Money that is not a flat's bill (builder's office, donations, deposits), and everything that belongs to one collection.
ALTER TYPE "TxnType" ADD VALUE IF NOT EXISTS 'DEPOSIT_IN';
ALTER TYPE "TxnType" ADD VALUE IF NOT EXISTS 'DEPOSIT_IN_REVERSAL';
ALTER TYPE "TxnType" ADD VALUE IF NOT EXISTS 'DEPOSIT_OUT';
CREATE TYPE "MoneySource" AS ENUM ('BUILDER', 'DONATION', 'DEPOSIT', 'OTHER');

ALTER TABLE "Collection" ADD COLUMN "budget" DECIMAL(14,2), ADD COLUMN "details" TEXT;
ALTER TABLE "Collection" ADD CONSTRAINT "budget_positive" CHECK ("budget" IS NULL OR "budget" > 0);

ALTER TABLE "Expense" ADD COLUMN "collectionId" TEXT;
CREATE INDEX "Expense_collectionId_idx" ON "Expense"("collectionId");
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Document" ADD COLUMN "collectionId" TEXT;
ALTER TABLE "Document" ADD CONSTRAINT "Document_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OtherReceipt" (
    "id" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "source" "MoneySource" NOT NULL,
    "payer" TEXT NOT NULL,
    "flatId" TEXT,
    "purpose" TEXT NOT NULL,
    "collectionId" TEXT,
    "accountId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "receivedOn" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "proofFileId" TEXT,
    "returnedOn" DATE,
    "cancelledOn" DATE,
    "cancelReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OtherReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OtherReceipt_idempotencyKey_key" ON "OtherReceipt"("idempotencyKey");
CREATE UNIQUE INDEX "OtherReceipt_buildingId_number_key" ON "OtherReceipt"("buildingId", "number");
CREATE INDEX "OtherReceipt_buildingId_receivedOn_idx" ON "OtherReceipt"("buildingId", "receivedOn");
CREATE INDEX "OtherReceipt_collectionId_idx" ON "OtherReceipt"("collectionId");
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "OtherReceipt_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "OtherReceipt_flatId_fkey" FOREIGN KEY ("flatId") REFERENCES "Flat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "OtherReceipt_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "OtherReceipt_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "OtherReceipt_proofFileId_fkey" FOREIGN KEY ("proofFileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialTransaction" ADD COLUMN "otherReceiptId" TEXT;
ALTER TABLE "FinancialTransaction" ADD CONSTRAINT "FinancialTransaction_otherReceiptId_fkey" FOREIGN KEY ("otherReceiptId") REFERENCES "OtherReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the database keeps by itself
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "other_receipt_positive" CHECK ("amount" > 0);
ALTER TABLE "OtherReceipt" ADD CONSTRAINT "only_deposits_go_back" CHECK ("returnedOn" IS NULL OR ("source" = 'DEPOSIT' AND "cancelledOn" IS NULL));
CREATE TRIGGER no_delete BEFORE DELETE ON "OtherReceipt" FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE FUNCTION freeze_other_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."amount", NEW."accountId", NEW."receivedOn", NEW."source", NEW."number", NEW."buildingId") IS DISTINCT FROM (OLD."amount", OLD."accountId", OLD."receivedOn", OLD."source", OLD."number", OLD."buildingId")
     OR (OLD."returnedOn" IS NOT NULL AND NEW."returnedOn" IS DISTINCT FROM OLD."returnedOn")
     OR (OLD."cancelledOn" IS NOT NULL AND NEW."cancelledOn" IS DISTINCT FROM OLD."cancelledOn") THEN
    RAISE EXCEPTION 'Money received cannot be altered: cancel it and enter it again' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER frozen_money BEFORE UPDATE ON "OtherReceipt" FOR EACH ROW EXECUTE FUNCTION freeze_other_receipt();
