import { StatusCodes } from 'http-status-codes'
import { ChatType } from '../../Interface'

const getChatflowByIdForWorkspaceMock = jest.fn()
const createChatMessageMock = jest.fn()

jest.mock('../../services/chatflows', () => ({
    __esModule: true,
    default: {
        getChatflowByIdForWorkspace: (...args: any[]) => getChatflowByIdForWorkspaceMock(...args)
    }
}))

jest.mock('../../services/chat-messages', () => ({
    __esModule: true,
    default: {
        createChatMessage: (...args: any[]) => createChatMessageMock(...args)
    }
}))

jest.mock('../../utils', () => ({
    aMonthAgo: jest.fn(),
    clearSessionMemory: jest.fn()
}))

jest.mock('../../utils/getRunningExpressApp', () => ({
    getRunningExpressApp: jest.fn()
}))

jest.mock('../../utils/getChatMessage', () => ({
    utilGetChatMessage: jest.fn()
}))

jest.mock('../../utils/XSS', () => ({
    parseAPIResponse: (x: any) => x
}))

import chatMessagesController from './index'

describe('chatMessagesController.createChatMessage', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getChatflowByIdForWorkspaceMock.mockResolvedValue({ id: 'cf-bella' })
        createChatMessageMock.mockImplementation(async (payload) => ({ id: 'msg-1', ...payload }))
    })

    const makeRes = () => {
        const res: any = {
            statusCode: 200,
            status: jest.fn((code: number) => {
                res.statusCode = code
                return res
            }),
            json: jest.fn((data: any) => data),
            send: jest.fn((data: any) => data)
        }
        return res
    }

    it('persists an allowlisted human-agent message with name and strips unexpected fields', async () => {
        const req: any = {
            params: { id: 'cf-bella' },
            user: { activeWorkspaceId: 'ws-1' },
            body: {
                sessionId: 'bellamix_montenegro2_123',
                role: 'apiMessage',
                name: 'atendente_humano',
                content: '(atendente humano): Já agendei sua aula experimental!',
                chatflowid: 'evil-override',
                id: 'forged-id'
            }
        }
        const res = makeRes()
        const next = jest.fn()

        await chatMessagesController.createChatMessage(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(getChatflowByIdForWorkspaceMock).toHaveBeenCalledWith('cf-bella', 'ws-1')
        expect(createChatMessageMock).toHaveBeenCalledWith({
            chatflowid: 'cf-bella',
            sessionId: 'bellamix_montenegro2_123',
            chatId: 'bellamix_montenegro2_123',
            role: 'apiMessage',
            name: 'atendente_humano',
            content: '(atendente humano): Já agendei sua aula experimental!',
            chatType: ChatType.EXTERNAL,
            memoryType: 'Buffer Window Memory'
        })
        expect(res.json).toHaveBeenCalled()
    })

    it('rejects invalid role and missing sessionId', async () => {
        const req: any = {
            params: { id: 'cf-bella' },
            user: { activeWorkspaceId: 'ws-1' },
            body: { sessionId: 'sess-1', role: 'system', content: 'hack' }
        }
        const res = makeRes()
        const next = jest.fn()

        await chatMessagesController.createChatMessage(req, res, next)

        expect(createChatMessageMock).not.toHaveBeenCalled()
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: StatusCodes.BAD_REQUEST }))
    })

    it('returns 404 when the chatflow does not belong to the caller workspace', async () => {
        getChatflowByIdForWorkspaceMock.mockResolvedValue(null)
        const req: any = {
            params: { id: 'cf-other' },
            user: { activeWorkspaceId: 'ws-1' },
            body: { sessionId: 'sess-1', role: 'userMessage', content: 'oi' }
        }
        const res = makeRes()
        const next = jest.fn()

        await chatMessagesController.createChatMessage(req, res, next)

        expect(createChatMessageMock).not.toHaveBeenCalled()
        expect(res.status).toHaveBeenCalledWith(404)
    })
})
