import { AIMessage, BaseMessage, ChatMessage, HumanMessage, SystemMessage } from '@langchain/core/messages'
import { zepMemoryToMessages } from '@langchain/community/memory/zep'
import { convertMessagesToCompletionsMessageParams } from '@langchain/openai'

const getMemoryMock = jest.fn()

jest.mock('@getzep/zep-js', () => {
    const actual = jest.requireActual('@getzep/zep-js')
    return {
        ...actual,
        ZepClient: { init: jest.fn(async () => ({ memory: { getMemory: getMemoryMock } })) }
    }
})

const { nodeClass: ZepMemoryNode, mapZepRolesToNamedMessages } = require('./ZepMemory')

const PHONE = '5511999990000'
const OTHER_PHONE = '5521988887777'
const BOT = 'bellamix_generica'

const describeMessage = (message: BaseMessage) => ({ type: message._getType(), name: message.name, content: message.content })

describe('ZepMemory role mapping (Xmacna multiplayer)', () => {
    describe('mapZepRolesToNamedMessages', () => {
        it('turns an unknown role into a named human message instead of a generic chat message', () => {
            const result = mapZepRolesToNamedMessages([new ChatMessage('oi', OTHER_PHONE)], PHONE, BOT)

            expect(result.map(describeMessage)).toEqual([{ type: 'human', name: OTHER_PHONE, content: 'oi' }])
        })

        it('names the messages the base class already recognised by prefix', () => {
            const result = mapZepRolesToNamedMessages([new HumanMessage('quero um curso'), new AIMessage('claro')], PHONE, BOT)

            expect(result.map(describeMessage)).toEqual([
                { type: 'human', name: PHONE, content: 'quero um curso' },
                { type: 'ai', name: BOT, content: 'claro' }
            ])
        })

        it('keeps the Zep summary as a system message', () => {
            const summary = new SystemMessage('resumo da conversa')

            const result = mapZepRolesToNamedMessages([summary, new ChatMessage('oi', PHONE)], 'human', BOT)

            expect(result[0]).toBe(summary)
            expect(describeMessage(result[1])).toEqual({ type: 'human', name: PHONE, content: 'oi' })
        })

        it('treats a role equal to both prefixes as the assistant, as the image in production does', () => {
            const result = mapZepRolesToNamedMessages([new HumanMessage('texto')], BOT, BOT)

            expect(result.map(describeMessage)).toEqual([{ type: 'ai', name: BOT, content: 'texto' }])
        })
    })

    describe('serialisation to the OpenAI chat completions payload', () => {
        const zepMemory = {
            messages: [
                { role: PHONE, content: 'oi' },
                { role: BOT, content: 'olá, sou a Bella' },
                { role: OTHER_PHONE, content: 'e eu sou outra pessoa' }
            ]
        }

        it('reproduces the incident with the upstream mapping: the phone number is sent as the role', () => {
            // humanPrefix stays "human" when the per-request override is dropped (flowise@3.1.4 without apiConfig)
            const upstream = zepMemoryToMessages(zepMemory, 'human', BOT)
            const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)

            const roles = convertMessagesToCompletionsMessageParams({ messages: upstream }).map((m) => m.role)
            warn.mockRestore()

            expect(roles).toEqual([PHONE, 'assistant', OTHER_PHONE])
        })

        it('sends only user/assistant roles, with the speaker in name', () => {
            const mapped = mapZepRolesToNamedMessages(zepMemoryToMessages(zepMemory, 'human', BOT), 'human', BOT)

            const payload = convertMessagesToCompletionsMessageParams({ messages: mapped }).map((m: any) => ({
                role: m.role,
                name: m.name,
                content: m.content
            }))

            expect(payload).toEqual([
                { role: 'user', name: PHONE, content: 'oi' },
                { role: 'assistant', name: BOT, content: 'olá, sou a Bella' },
                { role: 'user', name: OTHER_PHONE, content: 'e eu sou outra pessoa' }
            ])
        })
    })

    describe('roles outside the alphabet the chat APIs accept in name', () => {
        const toPayload = (roles: string[], humanPrefix = 'human') => {
            const zepMemory = { messages: roles.map((role, i) => ({ role, content: `m${i}` })) }
            const mapped = mapZepRolesToNamedMessages(zepMemoryToMessages(zepMemory, humanPrefix, BOT), humanPrefix, BOT)
            return convertMessagesToCompletionsMessageParams({ messages: mapped }) as any[]
        }

        it('sends a name the API accepts for phone, JID and display-name roles', () => {
            const payload = toPayload(['+5511999990000', '5511999990000@s.whatsapp.net', 'João Silva'])

            expect(payload.map((m) => ({ role: m.role, name: m.name }))).toEqual([
                { role: 'user', name: '5511999990000' },
                { role: 'user', name: '5511999990000' },
                { role: 'user', name: 'JoaoSilva' }
            ])
        })

        it('omits the name when nothing usable is left, instead of sending an empty one', () => {
            const payload = toPayload(['', '@s.whatsapp.net'])

            expect(payload.map((m) => m.role)).toEqual(['user', 'user'])
            expect(payload.every((m) => !('name' in m))).toBe(true)
        })

        it('still recognises the assistant by the role as stored, and cleans its name too', () => {
            const mapped = mapZepRolesToNamedMessages([new ChatMessage('oi', 'outro'), new AIMessage('olá')], 'human', 'Bella Atendimento')

            expect(mapped.map(describeMessage)).toEqual([
                { type: 'human', name: 'outro', content: 'oi' },
                { type: 'ai', name: 'BellaAtendimento', content: 'olá' }
            ])
        })

        it('does the same when the role equals the human prefix', () => {
            const payload = toPayload(['+55 11 99999-0000'], '+55 11 99999-0000')

            expect(payload).toEqual([{ role: 'user', content: 'm0', name: '551199999-0000' }])
        })
    })

    describe('ZepMemoryExtended.getChatMessages', () => {
        const initMemory = async (inputs: Record<string, unknown>) =>
            new ZepMemoryNode().init(
                { inputs: { baseURL: 'http://zep.invalid', memoryKey: 'chat_history', inputKey: 'input', sessionId: 's1', ...inputs } },
                '',
                { orgId: 'org' }
            )

        beforeEach(() => {
            getMemoryMock.mockReset()
            getMemoryMock.mockResolvedValue({
                summary: { content: 'resumo' },
                messages: [
                    { role: PHONE, content: 'oi' },
                    { role: BOT, content: 'olá' },
                    { role: 'human', content: 'mensagem gravada sem override' },
                    { role: OTHER_PHONE, content: '' }
                ]
            })
        })

        it('returns named human/ai messages for every stored role', async () => {
            const memory = await initMemory({ aiPrefix: BOT, humanPrefix: PHONE, k: '24' })

            const messages = (await memory.getChatMessages('sessao-teste', true)) as BaseMessage[]

            expect(messages.map(describeMessage)).toEqual([
                { type: 'system', name: undefined, content: 'resumo' },
                { type: 'human', name: PHONE, content: 'oi' },
                { type: 'ai', name: BOT, content: 'olá' },
                { type: 'human', name: 'human', content: 'mensagem gravada sem override' }
            ])
        })

        it('asks Zep for the session without lastN, as the image in production does', async () => {
            const memory = await initMemory({ aiPrefix: BOT, humanPrefix: PHONE, k: '24' })

            await memory.getChatMessages('sessao-teste', true)

            expect(getMemoryMock).toHaveBeenCalledWith('sessao-teste', undefined)
        })

        it('exposes the speaker name in the IMessage form', async () => {
            const memory = await initMemory({ aiPrefix: BOT, humanPrefix: PHONE })

            const messages = await memory.getChatMessages('sessao-teste')

            expect(messages.slice(1, 3)).toEqual([
                { type: 'userMessage', message: 'oi', name: PHONE },
                { type: 'apiMessage', message: 'olá', name: BOT }
            ])
        })
    })
})
