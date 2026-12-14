-- AlterTable
ALTER TABLE "admin" ADD COLUMN     "convite_ate" TIMESTAMP(3),
ADD COLUMN     "convite_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "admin_convite_hash_key" ON "admin"("convite_hash");
