import { toChatMessageName } from './messageName'

describe('toChatMessageName', () => {
    it.each([
        ['a phone number', '5511999990000', '5511999990000'],
        ['a bot identifier', 'bellamix_generica', 'bellamix_generica'],
        ['a phone with country prefix', '+5511999990000', '5511999990000'],
        ['a WhatsApp JID', '5511999990000@s.whatsapp.net', '5511999990000'],
        ['a group JID', '120363041234567890-1612345678@g.us', '120363041234567890-1612345678'],
        ['a name with space and accent', 'João Silva', 'JoaoSilva'],
        ['punctuation', 'dr. ana (sp)', 'dranasp']
    ])('reduces %s to the alphabet the chat APIs accept', (_, speaker, expected) => {
        expect(toChatMessageName(speaker)).toBe(expected)
        expect(expected).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
    })

    it('cuts the name at 64 characters', () => {
        expect(toChatMessageName('a'.repeat(80))).toBe('a'.repeat(64))
    })

    it.each([
        ['an empty string', ''],
        ['only invalid characters', '+ @'],
        ['only a domain', '@s.whatsapp.net'],
        ['undefined', undefined],
        ['null', null],
        ['a number', 5511]
    ])('gives no name for %s', (_, speaker) => {
        expect(toChatMessageName(speaker)).toBeUndefined()
    })
})
