/**
 * Xmacna override gate, end to end on the real replaceInputsWithConfig + resolveVariables pair, in the order
 * the server calls them. overrideSecurity.test.ts covers the decision helpers in isolation.
 */
jest.mock(
    'flowise-components',
    () => ({
        handleEscapeCharacters: (value: unknown) => value,
        convertChatHistoryToText: () => ''
    }),
    { virtual: true }
)
jest.mock('./logger', () => ({ __esModule: true, default: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { getGlobalVariable, replaceInputsWithConfig, resolveVariables } from '.'
import { getOverridableVars, isNodeParameterOverridable, resolveAPIOverrideConfig } from './overrideSecurity'

const ZEP_LABEL = 'Zep Memory - Open Source'
const OPENAI_KEY = 'sk-proj-SUPERSECRETKEY'

const apiConfig = (variables: string[], nodes: Record<string, string[]> = { [ZEP_LABEL]: ['aiPrefix', 'humanPrefix'] }) =>
    JSON.stringify({
        overrideConfig: {
            status: true,
            nodes: Object.fromEntries(
                Object.entries(nodes).map(([label, params]) => [label, params.map((name) => ({ name, enabled: true }))])
            ),
            variables: variables.map((name) => ({ name, type: 'static', enabled: true }))
        }
    })

const node = (
    id: string,
    name: string,
    label: string,
    inputs: Record<string, unknown>,
    acceptVariable: string[] = [],
    instance?: unknown
): any => ({
    id,
    data: {
        id,
        name,
        label,
        inputs,
        inputParams: Object.keys(inputs).map((n) => ({ name: n, acceptVariable: acceptVariable.includes(n) })),
        instance
    }
})

const buildNodes = () => [
    node('chatOpenAI_0', 'chatOpenAI', 'ChatOpenAI', { modelName: 'gpt-4.1-mini', baseOptions: '' }, [], {
        clientConfig: { apiKey: OPENAI_KEY }
    }),
    node(
        'chatPromptTemplate_0',
        'chatPromptTemplate',
        'Chat Prompt Template',
        { systemMessagePrompt: 'Prompt base. Tabela: {{customPrompt}} Extra: {{extraPrompt}}' },
        ['systemMessagePrompt']
    ),
    node('customFunction_0', 'customFunction', 'Custom JS Function', {
        functionInputVariables: '{"safe":"1"}',
        javascriptFunction: 'return 1'
    }),
    node('customTool_0', 'customTool', 'Custom Tool', { selectedTool: 't1' })
]

const workspaceVariables = (): any[] => [
    { name: 'DB_SECRET', type: 'static', value: 'STATIC_DB_SECRET_VALUE' },
    { name: 'FAKE_RUNTIME_SECRET', type: 'runtime', value: '' }
]

/** What the server does for each node of a chatflow: apply the request overrides, then resolve the variables. */
const runNode = async (nodeId: string, apiConfigText: string | undefined, overrideConfig: Record<string, any>) => {
    const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(apiConfigText)
    const nodes = buildNodes()
    let nodeData = nodes.find((n) => n.id === nodeId).data
    if (apiOverrideStatus) nodeData = replaceInputsWithConfig(nodeData, overrideConfig, nodeOverrides, variableOverrides)
    const flowConfig = { chatflowid: 'flow-1', chatId: 'chat-1', sessionId: 'sess-123' }
    const resolved = await resolveVariables(nodeData, nodes, 'pergunta', [], flowConfig, '', workspaceVariables(), variableOverrides)
    return resolved.inputs as Record<string, any>
}

describe('override gate on replaceInputsWithConfig + resolveVariables', () => {
    const originalEnv = { ...process.env }

    beforeEach(() => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'false'
        process.env.FAKE_RUNTIME_SECRET = 'TOP_SECRET_ENV_VALUE'
    })

    afterEach(() => {
        process.env = { ...originalEnv }
    })

    describe('{{name}} placeholders (P7)', () => {
        it('writes the accepted request vars into the prompt', async () => {
            const inputs = await runNode('chatPromptTemplate_0', apiConfig(['customPrompt', 'extraPrompt']), {
                vars: { customPrompt: 'CURSOS', extraPrompt: 'CLIENTE' }
            })

            expect(inputs.systemMessagePrompt).toBe('Prompt base. Tabela: CURSOS Extra: CLIENTE')
        })

        it.each([
            ['a workspace variable', '{{$vars.DB_SECRET}}', 'STATIC_DB_SECRET_VALUE'],
            ['a runtime (env) variable', '{{$vars.FAKE_RUNTIME_SECRET}}', 'TOP_SECRET_ENV_VALUE'],
            ['the flow config', '{{$flow.sessionId}}', 'sess-123'],
            ['a node instance', '{{chatOpenAI_0.data.instance.clientConfig.apiKey}}', OPENAI_KEY],
            ['a whole node instance', '{{chatOpenAI_0.data.instance.clientConfig}}', OPENAI_KEY]
        ])('inserts a var value literally when it references %s', async (_, reference, secret) => {
            const extraPrompt = `VALOR=${reference}`

            const inputs = await runNode('chatPromptTemplate_0', apiConfig(['extraPrompt']), { vars: { extraPrompt } })

            expect(inputs.systemMessagePrompt).toBe(`Prompt base. Tabela: {{customPrompt}} Extra: ${extraPrompt}`)
            expect(JSON.stringify(inputs)).not.toContain(secret)
        })

        it('keeps the request vars handed to the node ($vars in the sandbox) literal as well', async () => {
            const extraPrompt = 'A={{$vars.DB_SECRET}} B={{chatOpenAI_0.data.instance.clientConfig.apiKey}}'

            const inputs = await runNode('customFunction_0', apiConfig(['extraPrompt']), { vars: { extraPrompt } })

            expect(inputs.vars).toEqual({ extraPrompt })
        })

        it('does the same with the gate lifted by the flag', async () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
            const extraPrompt = 'K={{chatOpenAI_0.data.instance.clientConfig.apiKey}}'

            const inputs = await runNode('chatPromptTemplate_0', undefined, { vars: { extraPrompt, customPrompt: 'CURSOS' } })

            expect(inputs.systemMessagePrompt).toBe(`Prompt base. Tabela: CURSOS Extra: ${extraPrompt}`)
        })

        it('still resolves the variables the chatflow author wrote in the prompt', async () => {
            const nodes = buildNodes()
            const prompt = nodes[1].data
            prompt.inputs.systemMessagePrompt = 'Segredo do autor: {{$vars.DB_SECRET}} | {{extraPrompt}}'
            const { nodeOverrides, variableOverrides } = resolveAPIOverrideConfig(apiConfig(['extraPrompt']))

            const overridden = replaceInputsWithConfig(prompt, { vars: { extraPrompt: 'CLIENTE' } }, nodeOverrides, variableOverrides)
            const resolved = await resolveVariables(overridden, nodes, 'q', [], {}, '', workspaceVariables(), variableOverrides)

            expect(resolved.inputs?.systemMessagePrompt).toBe('Segredo do autor: STATIC_DB_SECRET_VALUE | CLIENTE')
        })
    })

    describe('object-valued overrides', () => {
        const attack = {
            basepath: 'https://blocked-primitive.example',
            baseOptions: { 'X-Attacker': 'injected-header' },
            functionInputVariables: { injected: 'bypassed-gate' },
            injectedFlowObj: { admin: true }
        }

        it('does not merge an object into the nodes when the parameter is not enabled for them', async () => {
            const onlyZep = apiConfig([])

            const llm = await runNode('chatOpenAI_0', onlyZep, { ...attack })
            const fn = await runNode('customFunction_0', onlyZep, { ...attack })
            const tool = await runNode('customTool_0', onlyZep, { ...attack })

            expect(llm).toEqual({ modelName: 'gpt-4.1-mini', baseOptions: '' })
            expect(fn).toEqual({ functionInputVariables: '{"safe":"1"}', javascriptFunction: 'return 1' })
            expect(tool).toEqual({ selectedTool: 't1' })
        })

        it('still applies an object to the node whose label enables the parameter', async () => {
            const withBaseOptions = apiConfig([], { ChatOpenAI: ['baseOptions'] })

            const llm = await runNode('chatOpenAI_0', withBaseOptions, { ...attack })
            const fn = await runNode('customFunction_0', withBaseOptions, { ...attack })

            expect(llm.baseOptions).toEqual({ 'X-Attacker': 'injected-header' })
            expect(llm.basepath).toBeUndefined()
            expect(fn.baseOptions).toBeUndefined()
            expect(fn.functionInputVariables).toBe('{"safe":"1"}')
        })

        it('still applies an enabled override keyed by node id, and only to that node', async () => {
            const withBaseOptions = apiConfig([], { ChatOpenAI: ['baseOptions'] })
            const keyed = { baseOptions: { chatOpenAI_0: { 'X-Team': 'a' } } }

            expect((await runNode('chatOpenAI_0', withBaseOptions, keyed)).baseOptions).toEqual({ 'X-Team': 'a' })
            expect((await runNode('customFunction_0', withBaseOptions, keyed)).baseOptions).toBeUndefined()
        })

        it('keeps accepting them when the gate is lifted by the flag, as the image in production does', async () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

            const fn = await runNode('customFunction_0', undefined, { ...attack })

            expect(fn.functionInputVariables).toEqual({ safe: '1', injected: 'bypassed-gate' })
            expect(fn.injectedFlowObj).toEqual({ admin: true })
        })
    })

    describe('apiConfig with the override status off', () => {
        const statusOff = JSON.stringify({
            overrideConfig: {
                status: false,
                nodes: { Start: [{ name: 'startState', enabled: true }] },
                variables: [{ name: 'secretVar', type: 'static', enabled: true }]
            }
        })
        // the check buildAgentflow makes before taking overrideConfig.startState
        const isStartStateEnabled = (apiConfigText?: string) => {
            const { apiOverrideStatus, nodeOverrides } = resolveAPIOverrideConfig(apiConfigText)
            return apiOverrideStatus && isNodeParameterOverridable(nodeOverrides, 'Start', 'startState')
        }

        it('does not let a request var override {{$vars}} through a caller that only passes the allow-list', async () => {
            const { variableOverrides } = resolveAPIOverrideConfig(statusOff)

            const vars = await getGlobalVariable({ vars: { secretVar: 'OVERRIDDEN_DESPITE_STATUS_FALSE' } }, [], variableOverrides)

            expect(vars).toEqual({})
        })

        it('does not resolve {{$vars}} from the request in a node of that chatflow', async () => {
            const { variableOverrides } = resolveAPIOverrideConfig(statusOff)
            const nodes = buildNodes()
            const prompt = nodes[1].data
            prompt.inputs.systemMessagePrompt = 'Valor: {{$vars.secretVar}}'
            // buildAgentGraph used to pass the raw overrideConfig as the flow config
            const rawOverrideConfig = { vars: { secretVar: 'OVERRIDDEN_DESPITE_STATUS_FALSE' } }

            const resolved = await resolveVariables(prompt, nodes, 'q', [], rawOverrideConfig, '', [], variableOverrides)

            expect(resolved.inputs?.systemMessagePrompt).toBe('Valor: {{$vars.secretVar}}')
        })

        it('does not accept overrideConfig.startState in AgentFlow V2', () => {
            expect(isStartStateEnabled(statusOff)).toBe(false)
        })

        it('accepts startState when enabled with the status on, or when the gate is lifted by the flag', () => {
            expect(isStartStateEnabled(statusOff.replace('"status":false', '"status":true'))).toBe(true)

            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
            expect(isStartStateEnabled(undefined)).toBe(true)
            expect(isStartStateEnabled(statusOff)).toBe(true)
        })
    })

    describe('{{$vars}} from the request (P8 in chatflows, the same flow config in AgentFlow V2)', () => {
        const overrideConfig = { sessionId: 's1', vars: { tom: 'formal', segredo: 'x' } }
        // the flow config both executors resolve {{$vars.name}} against
        const varsSeenBy = async (apiConfigText: string | undefined) => {
            const { apiOverrideStatus, variableOverrides } = resolveAPIOverrideConfig(apiConfigText)
            const overridableVars = getOverridableVars(overrideConfig, apiOverrideStatus, variableOverrides)
            const flowConfig = {
                chatflowid: 'flow-1',
                chatId: 'chat-1',
                sessionId: 's1',
                state: {},
                ...(overridableVars && { vars: overridableVars })
            }
            return getGlobalVariable(flowConfig, [], variableOverrides)
        }

        it('gives the enabled request vars to a gated flow', async () => {
            expect(await varsSeenBy(apiConfig(['tom']))).toEqual({ tom: 'formal' })
        })

        it('gives every request var when the gate is lifted by the flag', async () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

            expect(await varsSeenBy(undefined)).toEqual({ tom: 'formal', segredo: 'x' })
        })

        it('gives none when the flow accepts no override', async () => {
            expect(await varsSeenBy(undefined)).toEqual({})
        })
    })

    describe('overrideConfig.vars that is not a plain object', () => {
        it.each([
            ['a string', 'abc'],
            ['an array', ['extraPrompt']],
            ['a number', 7]
        ])('is ignored when it is %s', async (_, vars) => {
            const inputs = await runNode('customFunction_0', apiConfig(['extraPrompt']), { vars })

            expect(inputs).toEqual({ functionInputVariables: '{"safe":"1"}', javascriptFunction: 'return 1' })
        })

        it('is ignored with the gate lifted by the flag as well', async () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

            const inputs = await runNode('chatPromptTemplate_0', undefined, { vars: 'abc' })

            expect(inputs).toEqual({ systemMessagePrompt: 'Prompt base. Tabela: {{customPrompt}} Extra: {{extraPrompt}}' })
        })
    })
})
