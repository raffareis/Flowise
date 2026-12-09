import { filterOverridableVars, isNodeParameterOverridable, isVariableOverridable, resolveAPIOverrideConfig } from './overrideSecurity'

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

        it('reports the override status off when the apiConfig says so', () => {
            expect(resolveAPIOverrideConfig(bellaApiConfig(false)).apiOverrideStatus).toBe(false)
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
