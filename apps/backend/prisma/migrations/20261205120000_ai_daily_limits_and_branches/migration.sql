-- Chat branches (message tree), per-chat system prompt, pinning
ALTER TABLE "Conversation" ADD COLUMN "systemPrompt" TEXT,
ADD COLUMN "currentId" TEXT,
ADD COLUMN "summaryUpToId" TEXT,
ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ConversationMessage" ADD COLUMN "parentId" TEXT,
ADD COLUMN "model" TEXT;

CREATE INDEX "ConversationMessage_parentId_idx" ON "ConversationMessage"("parentId");

-- Existing threads are linear: each message's parent is the previous one, the leaf is the last one
UPDATE "ConversationMessage" m SET "parentId" = s.prev
FROM (SELECT id, LAG(id) OVER (PARTITION BY "conversationId" ORDER BY "createdAt", id) AS prev FROM "ConversationMessage") s
WHERE m.id = s.id;

UPDATE "Conversation" c SET "currentId" = (
  SELECT m.id FROM "ConversationMessage" m WHERE m."conversationId" = c.id ORDER BY m."createdAt" DESC, m.id DESC LIMIT 1
);

-- Daily token caps
CREATE TABLE "AiLimitSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "defaultDailyTokens" INTEGER NOT NULL DEFAULT 100000,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiLimitSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserAiLimit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dailyTokens" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserAiLimit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserAiLimit_userId_key" ON "UserAiLimit"("userId");

ALTER TABLE "UserAiLimit" ADD CONSTRAINT "UserAiLimit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
