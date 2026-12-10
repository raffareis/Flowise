import { AIMessage, BaseMessage, HumanMessage } from '@langchain/core/messages'

const {
    nodeClass: BufferWindowMemoryNode,
    estimateMessageTokens,
    trimMessagesByTokenLimit
} = require('./BufferWindowMemory')

describe('BufferWindowMemory token budget and DB windowing', () => {
    describe('trimMessagesByTokenLimit', () => {
        it('returns all messages when maxTokenLimit is unset or non-positive', () => {
            const msgs = [
                { role: 'userMessage', content: 'oi' },
                { role: 'apiMessage', content: 'olá' }
            ]
            expect(trimMessagesByTokenLimit(msgs, undefined)).toEqual(msgs)
            expect(trimMessagesByTokenLimit(msgs, 0)).toEqual(msgs)
            expect(trimMessagesByTokenLimit(msgs, -10)).toEqual(msgs)
        })

        it('keeps the newest contiguous suffix that fits within maxTokenLimit in chronological order', () => {
            const msgs = [
                { role: 'userMessage', content: 'a'.repeat(350) }, // ~104 tokens
                { role: 'apiMessage', content: 'b'.repeat(350) }, // ~104 tokens
                { role: 'userMessage', content: 'c'.repeat(350) }, // ~104 tokens
                { role: 'apiMessage', content: 'd'.repeat(350) } // ~104 tokens
            ]
            const result = trimMessagesByTokenLimit(msgs, 220)
            expect(result).toEqual(msgs.slice(2))
            const total = result.reduce((sum: number, m: { content: string }) => sum + estimateMessageTokens(m), 0)
            expect(total).toBeLessThanOrEqual(220)
        })

        it('does not include an older smaller message once a newer message overflows the budget', () => {
            const msgs = [
                { role: 'userMessage', content: 'curta' },
                { role: 'apiMessage', content: 'x'.repeat(2000) },
                { role: 'userMessage', content: 'ultima' }
            ]
            const result = trimMessagesByTokenLimit(msgs, 100)
            expect(result).toEqual([msgs[2]])
        })

        it('caps a large conversation under 5000 tokens', () => {
            const msgs = Array.from({ length: 80 }, (_, idx) => ({
                role: idx % 2 === 0 ? 'userMessage' : 'apiMessage',
                name: idx % 2 === 0 ? '5551999000111' : 'bellamix_montenegro2',
                content: `mensagem ${idx} ` + 'texto '.repeat(120) // ~215 tokens each
            }))
            const result = trimMessagesByTokenLimit(msgs, 5000)
            expect(result.length).toBeGreaterThan(15)
            expect(result.length).toBeLessThan(msgs.length)
            expect(result[result.length - 1]).toEqual(msgs[msgs.length - 1])
            const total = result.reduce(
                (sum: number, m: { content: string; name?: string }) => sum + estimateMessageTokens(m),
                0
            )
            expect(total).toBeLessThanOrEqual(5000)
        })
    })

    describe('BufferWindowMemoryExtended.getChatMessages', () => {
        const makeMemory = async (inputs: Record<string, unknown>, dbRowsDesc: any[]) => {
            const find = jest.fn(async () => dbRowsDesc)
            const appDataSource = {
                getRepository: jest.fn(() => ({ find }))
            }
            const node = new BufferWindowMemoryNode()
            const memory = await node.init(
                { inputs },
                '',
                {
                    appDataSource,
                    databaseEntities: { ChatMessage: 'ChatMessageEntity' },
                    chatflowid: 'cf-bella',
                    orgId: 'org-1'
                }
            )
            return { memory, find }
        }

        it('queries newest-first with DESC and take, restores ASC order, preserves names, and enforces maxTokenLimit', async () => {
            const rowsDesc = [
                { role: 'apiMessage', name: 'bellamix_montenegro2', content: 'Resposta recente 2' },
                { role: 'userMessage', name: '5551999000111', content: 'Pergunta recente 2' },
                { role: 'apiMessage', name: 'bellamix_montenegro2', content: 'x'.repeat(20000) }, // > 5000 tokens
                { role: 'userMessage', name: '5551999000111', content: 'Pergunta antiga 1' }
            ]
            const { memory, find } = await makeMemory({ k: '50', maxTokenLimit: '5000' }, rowsDesc)

            const messages = (await memory.getChatMessages('sess-1', true)) as BaseMessage[]

            expect(find).toHaveBeenCalledWith({
                where: { sessionId: 'sess-1', chatflowid: 'cf-bella' },
                order: { createdDate: 'DESC' },
                take: 100
            })
            expect(messages).toHaveLength(2)
            expect(messages[0]).toBeInstanceOf(HumanMessage)
            expect(messages[0].content).toBe('Pergunta recente 2')
            expect(messages[0].name).toBe('5551999000111')
            expect(messages[1]).toBeInstanceOf(AIMessage)
            expect(messages[1].content).toBe('Resposta recente 2')
            expect(messages[1].name).toBe('bellamix_montenegro2')
        })

        it('defaults k to 100 turns when k is omitted and maxTokenLimit is configured', async () => {
            const { memory, find } = await makeMemory({ k: '', maxTokenLimit: '5000' }, [])

            await memory.getChatMessages('sess-2', false)

            expect(find).toHaveBeenCalledWith({
                where: { sessionId: 'sess-2', chatflowid: 'cf-bella' },
                order: { createdDate: 'DESC' },
                take: 200
            })
        })

        it('skips the DB query when k <= 0', async () => {
            const { memory, find } = await makeMemory({ k: '0', maxTokenLimit: '5000' }, [])

            const messages = await memory.getChatMessages('sess-3', false)

            expect(find).not.toHaveBeenCalled()
            expect(messages).toEqual([])
        })
    })
})
