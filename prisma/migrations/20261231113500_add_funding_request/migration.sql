CREATE TABLE "FundingRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundingRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FundingRequest_reference_key" ON "FundingRequest"("reference");
CREATE INDEX "FundingRequest_userId_createdAt_idx" ON "FundingRequest"("userId", "createdAt");

ALTER TABLE "FundingRequest"
ADD CONSTRAINT "FundingRequest_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
