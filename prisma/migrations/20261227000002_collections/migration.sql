-- Named collections (deposit, festival, painting fund and so on)
ALTER TYPE "ChargeType" ADD VALUE IF NOT EXISTS 'DEPOSIT' BEFORE 'LATE_FEE';

CREATE TABLE "Collection" (
    "id" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "ChargeType" NOT NULL,
    "amount" DECIMAL(14,2),
    "dueDate" DATE,
    "closedOn" DATE,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Collection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Collection_buildingId_closedOn_idx" ON "Collection"("buildingId", "closedOn");
ALTER TABLE "Collection" ADD CONSTRAINT "Collection_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Collection" ADD CONSTRAINT "collection_positive" CHECK ("amount" IS NULL OR "amount" > 0);
CREATE TRIGGER no_delete BEFORE DELETE ON "Collection" FOR EACH ROW EXECUTE FUNCTION forbid_change();

ALTER TABLE "MaintenanceBill" ADD COLUMN "collectionId" TEXT;
CREATE INDEX "MaintenanceBill_collectionId_idx" ON "MaintenanceBill"("collectionId");
ALTER TABLE "MaintenanceBill" ADD CONSTRAINT "MaintenanceBill_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentSubmission" ADD COLUMN "billId" TEXT;
