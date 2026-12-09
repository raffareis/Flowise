import { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Xmacna multiplayer: chat_message.name stores who spoke (the customer's phone, the bot identifier).
 *
 * Replaces AddNameToChatHistory1711637331047 from the 3.0.x fork, which stopped being registered for
 * Postgres and SQLite in a 2025 merge and added the wrong column on MySQL. Databases created by the
 * 2024 builds (Xmacna production) already have the column, so `up` only adds it when it is missing
 * and `down` keeps it: dropping it would delete data this migration did not create.
 */
export class AddNameToChatMessage1796853600000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Checked first on purpose: ALTER TABLE takes an ACCESS EXCLUSIVE lock on chat_message even when
        // IF NOT EXISTS makes it a no-op, and in production the column is already there on a busy table.
        const columnExists = await queryRunner.hasColumn('chat_message', 'name')
        if (!columnExists) await queryRunner.query(`ALTER TABLE "chat_message" ADD COLUMN IF NOT EXISTS "name" TEXT;`)
    }

    public async down(): Promise<void> {
        // intentionally empty, see the note above
    }
}
