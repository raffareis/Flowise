import { AddNameToChatMessage1796853600000 as Postgres } from './postgres/1796853600000-AddNameToChatMessage'
import { AddNameToChatMessage1796853600000 as Sqlite } from './sqlite/1796853600000-AddNameToChatMessage'
import { AddNameToChatMessage1796853600000 as Mysql } from './mysql/1796853600000-AddNameToChatMessage'
import { AddNameToChatMessage1796853600000 as Mariadb } from './mariadb/1796853600000-AddNameToChatMessage'

const queryRunner = (columnExists: boolean) => ({
    hasColumn: jest.fn().mockResolvedValue(columnExists),
    query: jest.fn().mockResolvedValue(undefined)
})

describe.each([
    ['postgres', Postgres],
    ['sqlite', Sqlite],
    ['mysql', Mysql],
    ['mariadb', Mariadb]
])('AddNameToChatMessage1796853600000 on %s', (_, Migration) => {
    it('adds chat_message.name when the column is missing', async () => {
        const runner = queryRunner(false)

        await new Migration().up(runner as any)

        expect(runner.hasColumn).toHaveBeenCalledWith('chat_message', 'name')
        expect(runner.query).toHaveBeenCalledTimes(1)
        expect(runner.query.mock.calls[0][0]).toMatch(/ALTER TABLE .chat_message. ADD COLUMN .*name.* TEXT/)
    })

    it('runs no statement when the column already exists, so the table is not locked', async () => {
        const runner = queryRunner(true)

        await new Migration().up(runner as any)

        expect(runner.query).not.toHaveBeenCalled()
    })

    it('does not drop the column on revert', async () => {
        const runner = queryRunner(true)

        await (new Migration() as any).down(runner)

        expect(runner.query).not.toHaveBeenCalled()
    })
})
