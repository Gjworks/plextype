CREATE TABLE "AuditLog" (
  "id" SERIAL NOT NULL,
  "action" VARCHAR(100) NOT NULL,
  "actorId" INTEGER,
  "actorName" VARCHAR(100),
  "targetType" VARCHAR(50),
  "targetId" VARCHAR(100),
  "summary" VARCHAR(255),
  "metadata" JSONB,
  "ip" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_audit_log_created" ON "AuditLog"("createdAt");
CREATE INDEX "idx_audit_log_actor" ON "AuditLog"("actorName", "id");
CREATE INDEX "idx_audit_log_action" ON "AuditLog"("action", "id");
CREATE INDEX "idx_audit_log_target" ON "AuditLog"("targetType", "targetId");
