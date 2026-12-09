import { mapChatMessageToBaseMessage } from './utils'

const describeMessage = (message: any) => ({ type: message._getType(), name: message.name })

describe('mapChatMessageToBaseMessage keeps the speaker name (Xmacna multiplayer)', () => {
    it('names a user message without uploads', async () => {
        const [message] = await mapChatMessageToBaseMessage([{ role: 'userMessage', content: 'oi', name: '5511999990000' }], 'org')

        expect(describeMessage(message)).toEqual({ type: 'human', name: '5511999990000' })
        expect(message.content).toBe('oi')
    })

    it('names a user message with uploads', async () => {
        const fileUploads = JSON.stringify([{ type: 'url', name: 'foto.png', mime: 'image/png', data: 'https://example.com/foto.png' }])

        const [message] = await mapChatMessageToBaseMessage(
            [{ type: 'userMessage', content: 'veja', name: '5511999990000', fileUploads }],
            'org'
        )

        expect(describeMessage(message)).toEqual({ type: 'human', name: '5511999990000' })
        expect(message.content).toEqual([
            { type: 'text', text: 'veja' },
            { type: 'image_url', image_url: { url: 'https://example.com/foto.png' } }
        ])
    })

    it('names a user message whose uploads cannot be parsed', async () => {
        const [message] = await mapChatMessageToBaseMessage(
            [{ role: 'userMessage', content: 'oi', name: '5511999990000', fileUploads: '{not json' }],
            'org'
        )

        expect(describeMessage(message)).toEqual({ type: 'human', name: '5511999990000' })
    })

    it('names the assistant message', async () => {
        const [message] = await mapChatMessageToBaseMessage([{ role: 'apiMessage', content: 'olá', name: 'bella_unidade_teste' }], 'org')

        expect(describeMessage(message)).toEqual({ type: 'ai', name: 'bella_unidade_teste' })
    })

    it('reduces the name to what the chat APIs accept and leaves it out when there is none', async () => {
        const messages = await mapChatMessageToBaseMessage(
            [
                { role: 'userMessage', content: 'a', name: '5511999990000@s.whatsapp.net' },
                { role: 'userMessage', content: 'b', name: '' },
                { role: 'userMessage', content: 'c' }
            ],
            'org'
        )

        expect(messages.map((m) => m.name)).toEqual(['5511999990000', undefined, undefined])
    })
})
