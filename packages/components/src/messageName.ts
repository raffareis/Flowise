/**
 * Xmacna multiplayer: the speaker of a chat message (the customer's phone, the bot identifier) travels in the
 * message `name`. Chat-completion APIs only take ^[a-zA-Z0-9_-]{1,64}$ there and answer 400 to anything else,
 * so whatever is stored as a role or prefix is reduced to that alphabet before it reaches a model:
 * a WhatsApp JID loses its @domain, accents are folded, every other character is dropped.
 *
 * @returns the name to send, or undefined when nothing usable is left (the message then goes without name)
 */
export const toChatMessageName = (speaker: unknown): string | undefined => {
    if (typeof speaker !== 'string') return undefined

    const name = speaker
        .split('@')[0]
        .normalize('NFD')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64)

    return name || undefined
}
