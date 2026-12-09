import {
    filterOverridableVars,
    getNodeTextInputAfterOverride,
    getOverridableVars,
    isNodeParameterOverridable,
    isVariableOverridable,
    replaceVarPlaceholders,
    resolveAPIOverrideConfig
} from './overrideSecurity'

const ZEP_LABEL = 'Zep Memory - Open Source'

const bellaApiConfig = (status: boolean) =>
    JSON.stringify({
        overrideConfig: {
            status,
            nodes: {
                [ZEP_LABEL]: [
                    { label: 'AI Prefix', name: 'aiPrefix', type: 'string', enabled: true },
                    { label: 'Human Prefix', name: 'humanPrefix', type: 'string', enabled: true },
                    { label: 'Base URL', name: 'baseURL', type: 'string', enabled: false }
                ]
            },
            variables: [
                { name: 'customPrompt', type: 'static', enabled: true },
                { name: 'extraPrompt', type: 'static', enabled: true },
                { name: 'agent_id', type: 'static', enabled: false }
            ]
        }
    })

const requestVars = { customPrompt: 'tabela de cursos', extraPrompt: 'contexto do cliente', agent_id: 'a1', product_id: 'p1' }

describe('override gate (FLOWISE_DISABLE_OVERRIDE_SECURITY and its transition mode)', () => {
    const originalFlag = process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY

    afterEach(() => {
        if (originalFlag === undefined) delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
        else process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = originalFlag
    })

    describe('flag on', () => {
        beforeEach(() => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
        })

        it.each([
            ['no apiConfig', undefined],
            ['null apiConfig', null],
            ['empty apiConfig', '{}'],
            ['apiConfig with the override status off', bellaApiConfig(false)]
        ])('lifts the gate for a chatflow with %s', (_, apiConfig) => {
            const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(apiConfig)

            expect(apiOverrideStatus).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, 'Any Other Node', 'baseURL')).toBe(true)
            expect(isVariableOverridable(variableOverrides, 'product_id')).toBe(true)
            expect(filterOverridableVars(requestVars, variableOverrides)).toEqual(requestVars)
        })

        it('keeps the gate for a chatflow whose apiConfig has the override status on (transition mode)', () => {
            const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(bellaApiConfig(true))

            expect(apiOverrideStatus).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'aiPrefix')).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'baseURL')).toBe(false)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'sessionId')).toBe(false)
            expect(isNodeParameterOverridable(nodeOverrides, 'ChatOpenAI', 'basepath')).toBe(false)
            expect(filterOverridableVars(requestVars, variableOverrides)).toEqual({
                customPrompt: 'tabela de cursos',
                extraPrompt: 'contexto do cliente'
            })
        })

        it('does not let a stored apiConfig forge the lifted gate with empty allow-lists', () => {
            const forged = JSON.stringify({ overrideConfig: { status: true, nodes: {}, variables: [] } })

            const { nodeOverrides, variableOverrides } = resolveAPIOverrideConfig(forged)

            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(false)
            expect(isVariableOverridable(variableOverrides, 'customPrompt')).toBe(false)
        })
    })

    describe.each([
        ['unset', undefined],
        ['false', 'false'],
        ['not exactly "true"', '1']
    ])('flag %s', (_, flag) => {
        beforeEach(() => {
            if (flag === undefined) delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
            else process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = flag
        })

        it('overrides nothing for a chatflow without apiConfig', () => {
            const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(undefined)

            expect(apiOverrideStatus).toBe(false)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(false)
            expect(filterOverridableVars(requestVars, variableOverrides)).toEqual({})
        })

        it('applies the allow-list of a chatflow with the override status on', () => {
            const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(bellaApiConfig(true))

            expect(apiOverrideStatus).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(true)
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'baseURL')).toBe(false)
            expect(Object.keys(filterOverridableVars(requestVars, variableOverrides))).toEqual(['customPrompt', 'extraPrompt'])
        })

        it('hands out a closed gate when the apiConfig has the override status off, whatever it still lists as enabled', () => {
            const { nodeOverrides, variableOverrides, apiOverrideStatus } = resolveAPIOverrideConfig(bellaApiConfig(false))

            expect(apiOverrideStatus).toBe(false)
            expect(nodeOverrides).toEqual({})
            expect(variableOverrides).toEqual([])
            expect(isNodeParameterOverridable(nodeOverrides, ZEP_LABEL, 'humanPrefix')).toBe(false)
            expect(isVariableOverridable(variableOverrides, 'customPrompt')).toBe(false)
            expect(filterOverridableVars(requestVars, variableOverrides)).toEqual({})
        })
    })

    describe('filterOverridableVars', () => {
        const { variableOverrides } = resolveAPIOverrideConfig(bellaApiConfig(true))

        it.each([
            ['a string', 'customPrompt'],
            ['an array', ['customPrompt']],
            ['null', null],
            ['undefined', undefined]
        ])('yields no vars when vars is %s', (_, vars) => {
            expect(filterOverridableVars(vars, variableOverrides)).toEqual({})
        })

        it('copies an own __proto__ key as data instead of changing the prototype', () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
            const ungated = resolveAPIOverrideConfig(undefined).variableOverrides

            const filtered = filterOverridableVars(JSON.parse('{"__proto__":{"polluted":true},"extraPrompt":"x"}'), ungated)

            expect(Object.getPrototypeOf(filtered)).toBe(Object.prototype)
            expect((filtered as any).polluted).toBeUndefined()
            expect(filtered.extraPrompt).toBe('x')
        })
    })

    it('throws on an apiConfig that is not valid JSON, so the caller can close the gate', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(() => resolveAPIOverrideConfig('{not json')).toThrow(SyntaxError)
    })
})

describe('replaceVarPlaceholders ({{name}} placeholders in node inputs)', () => {
    it('replaces every occurrence in every string input', () => {
        const inputs = {
            systemMessagePrompt: 'Tabela: {{customPrompt}}\nContexto: {{extraPrompt}}\nDe novo: {{customPrompt}}',
            humanMessagePrompt: '{{extraPrompt}}'
        }

        replaceVarPlaceholders(inputs, { customPrompt: 'CURSOS', extraPrompt: 'CLIENTE' })

        expect(inputs).toEqual({
            systemMessagePrompt: 'Tabela: CURSOS\nContexto: CLIENTE\nDe novo: CURSOS',
            humanMessagePrompt: 'CLIENTE'
        })
    })

    it('inserts the value literally, without expanding replacement patterns', () => {
        const inputs = { systemMessagePrompt: 'antes {{extraPrompt}} depois' }

        replaceVarPlaceholders(inputs, { extraPrompt: "preço $& $1 $$ $` $'" })

        expect(inputs.systemMessagePrompt).toBe("antes preço $& $1 $$ $` $' depois")
    })

    it('does not expand a placeholder that arrives inside another var value', () => {
        const inputs = { systemMessagePrompt: '{{extraPrompt}} | {{customPrompt}}' }

        replaceVarPlaceholders(inputs, { extraPrompt: 'veja {{customPrompt}}', customPrompt: 'SEGREDO' })

        expect(inputs.systemMessagePrompt).toBe('veja {{customPrompt}} | SEGREDO')
    })

    it('leaves placeholders without a matching var, and other variable syntaxes, untouched', () => {
        const inputs = {
            systemMessagePrompt: '{{desconhecida}} {{$vars.extraPrompt}} {dataHora} {{ extraPrompt }}',
            promptValues: '{"question":"{{question}}","dataHora":"{{setVariable_0.data.instance}}"}'
        }
        const before = { ...inputs }

        replaceVarPlaceholders(inputs, { extraPrompt: 'X' })

        expect(inputs).toEqual(before)
    })

    it('only touches string inputs', () => {
        const tools = ['{{extraPrompt}}']
        const inputs = { tools, temperature: 0.3, memory: null, nested: { text: '{{extraPrompt}}' } }

        replaceVarPlaceholders(inputs, { extraPrompt: 'X' })

        expect(inputs).toEqual({ tools: ['{{extraPrompt}}'], temperature: 0.3, memory: null, nested: { text: '{{extraPrompt}}' } })
        expect(inputs.tools).toBe(tools)
    })

    it.each([
        ['a number', 42, '42'],
        ['a boolean', false, 'false'],
        ['an object', { a: 1 }, '{"a":1}'],
        ['null', null, ''],
        ['an empty string', '', '']
    ])('renders %s', (_, value, expected) => {
        const inputs = { systemMessagePrompt: '[{{valor}}]' }

        replaceVarPlaceholders(inputs, { valor: value })

        expect(inputs.systemMessagePrompt).toBe(`[${expected}]`)
    })

    it('ignores inherited keys such as constructor', () => {
        const inputs = { systemMessagePrompt: '{{constructor}} {{toString}} {{extraPrompt}}' }

        replaceVarPlaceholders(inputs, { extraPrompt: 'X' })

        expect(inputs.systemMessagePrompt).toBe('{{constructor}} {{toString}} X')
    })

    describe('with the override gate', () => {
        const originalFlag = process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
        const prompt = 'Tabela: {{customPrompt}} | Contexto: {{extraPrompt}}'
        const vars = { customPrompt: 'CURSOS', extraPrompt: 'CLIENTE' }
        const onlyExtraPrompt = JSON.stringify({
            overrideConfig: { status: true, nodes: {}, variables: [{ name: 'extraPrompt', type: 'static', enabled: true }] }
        })
        const render = (apiConfig?: string) => {
            const inputs = { systemMessagePrompt: prompt }
            replaceVarPlaceholders(inputs, filterOverridableVars(vars, resolveAPIOverrideConfig(apiConfig).variableOverrides))
            return inputs.systemMessagePrompt
        }

        afterEach(() => {
            if (originalFlag === undefined) delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
            else process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = originalFlag
        })

        it('uses every var when the gate is lifted', () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

            expect(render()).toBe('Tabela: CURSOS | Contexto: CLIENTE')
        })

        it('uses only the enabled vars when the chatflow is gated, with the flag on or off', () => {
            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
            expect(render(onlyExtraPrompt)).toBe('Tabela: {{customPrompt}} | Contexto: CLIENTE')

            process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'false'
            expect(render(onlyExtraPrompt)).toBe('Tabela: {{customPrompt}} | Contexto: CLIENTE')
        })
    })
})

describe('getOverridableVars (request vars for {{$vars.name}})', () => {
    const originalFlag = process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
    const overrideConfig = { sessionId: 's1', humanPrefix: '5511999990000', vars: { tom: 'formal', segredo: 'x' } }
    const onlyTom = JSON.stringify({
        overrideConfig: { status: true, nodes: {}, variables: [{ name: 'tom', type: 'static', enabled: true }] }
    })
    const varsFor = (apiConfig: string | undefined, request: Record<string, unknown> | undefined) => {
        const { apiOverrideStatus, variableOverrides } = resolveAPIOverrideConfig(apiConfig)
        return getOverridableVars(request, apiOverrideStatus, variableOverrides)
    }

    afterEach(() => {
        if (originalFlag === undefined) delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
        else process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = originalFlag
    })

    it('returns every var, and only the vars, when the gate is lifted', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(varsFor(undefined, overrideConfig)).toEqual({ tom: 'formal', segredo: 'x' })
    })

    it('returns only the enabled vars of a gated chatflow', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
        expect(varsFor(onlyTom, overrideConfig)).toEqual({ tom: 'formal' })

        delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
        expect(varsFor(onlyTom, overrideConfig)).toEqual({ tom: 'formal' })
    })

    it('returns nothing when the chatflow does not accept overrides', () => {
        delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY

        expect(varsFor(undefined, overrideConfig)).toBeUndefined()
        expect(
            varsFor(JSON.stringify({ overrideConfig: { status: false, variables: [{ name: 'tom', enabled: true }] } }), overrideConfig)
        ).toBeUndefined()
    })

    it('returns nothing when the request sends no usable vars', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(varsFor(undefined, undefined)).toBeUndefined()
        expect(varsFor(undefined, { sessionId: 's1' })).toBeUndefined()
        expect(varsFor(undefined, { vars: 'tom=formal' })).toBeUndefined()
        expect(varsFor(onlyTom, { vars: { segredo: 'x' } })).toBeUndefined()
    })

    it('does not hand out the object of the request, which the override step rewrites in place', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(varsFor(undefined, overrideConfig)).not.toBe(overrideConfig.vars)
    })
})

describe('getNodeTextInputAfterOverride (speaker name stored in chat_message.name)', () => {
    const originalFlag = process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
    const zepNode = {
        id: 'ZepMemory_1',
        label: 'Zep Memory - Open Source',
        inputs: { humanPrefix: 'human', aiPrefix: 'bellamix_generica' }
    }
    const request = { humanPrefix: '5511999990000', aiPrefix: 'bella_unidade_x' }
    const onlyHumanPrefix = JSON.stringify({
        overrideConfig: { status: true, nodes: { [zepNode.label]: [{ name: 'humanPrefix', enabled: true }] }, variables: [] }
    })
    const prefixFor = (prefix: string, apiConfig: string | undefined, overrideConfig: Record<string, unknown> | undefined) => {
        const { apiOverrideStatus, nodeOverrides } = resolveAPIOverrideConfig(apiConfig)
        return getNodeTextInputAfterOverride(zepNode, prefix, overrideConfig, apiOverrideStatus, nodeOverrides)
    }

    afterEach(() => {
        if (originalFlag === undefined) delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY
        else process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = originalFlag
    })

    it('uses the request prefixes when the gate is lifted', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(prefixFor('humanPrefix', undefined, request)).toBe('5511999990000')
        expect(prefixFor('aiPrefix', undefined, request)).toBe('bella_unidade_x')
    })

    it('uses the request prefix only for the parameters a gated chatflow enables', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(prefixFor('humanPrefix', onlyHumanPrefix, request)).toBe('5511999990000')
        expect(prefixFor('aiPrefix', onlyHumanPrefix, request)).toBe('bellamix_generica')
    })

    it('uses the prefixes saved in the node when the chatflow does not accept overrides', () => {
        delete process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY

        expect(prefixFor('humanPrefix', undefined, request)).toBe('human')
        expect(prefixFor('aiPrefix', undefined, request)).toBe('bellamix_generica')
    })

    it('accepts the override keyed by node id and ignores another node', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'

        expect(prefixFor('humanPrefix', undefined, { humanPrefix: { ZepMemory_1: '5521988887777' } })).toBe('5521988887777')
        expect(prefixFor('humanPrefix', undefined, { humanPrefix: { ZepMemory_0: '5521988887777' } })).toBe('human')
    })

    it('falls back to the node when the request sends nothing usable, and to undefined without a memory node', () => {
        process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY = 'true'
        const { apiOverrideStatus, nodeOverrides } = resolveAPIOverrideConfig(undefined)

        expect(prefixFor('humanPrefix', undefined, undefined)).toBe('human')
        expect(prefixFor('humanPrefix', undefined, { humanPrefix: '' })).toBe('human')
        expect(prefixFor('humanPrefix', undefined, { humanPrefix: 5511 })).toBe('human')
        expect(getNodeTextInputAfterOverride(undefined, 'humanPrefix', request, apiOverrideStatus, nodeOverrides)).toBeUndefined()
    })
})
