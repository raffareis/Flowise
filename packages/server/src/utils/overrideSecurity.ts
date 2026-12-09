import { ICommonObject } from 'flowise-components'
import { INodeOverrides, IVariableOverride } from '../Interface'

/**
 * Xmacna override gate.
 *
 * Upstream applies the overrideConfig of a prediction request (node parameters and vars) only to what
 * the chatflow allow-lists in apiConfig.overrideConfig. The Xmacna bots predate that allow-list: every
 * request overrides the memory prefixes and a set of vars, and the production chatflows have no
 * apiConfig. FLOWISE_DISABLE_OVERRIDE_SECURITY=true keeps them working by lifting the gate.
 *
 * Transition mode: the flag does not win over a chatflow whose apiConfig.overrideConfig.status is on.
 * That chatflow is gated by its own allow-list even with the flag set, so chatflows can be migrated
 * one at a time and the flag switched off last. With the flag unset this is plain upstream behaviour.
 */
export const isOverrideSecurityDisabled = (): boolean => process.env.FLOWISE_DISABLE_OVERRIDE_SECURITY === 'true'

/**
 * Allow-lists handed out when the gate is lifted for a chatflow. They are compared by identity, so an
 * apiConfig stored in the database can never produce them.
 */
const UNGATED_NODE_OVERRIDES: INodeOverrides = Object.freeze({})
const UNGATED_VARIABLE_OVERRIDES = Object.freeze([]) as unknown as IVariableOverride[]

export interface IAPIOverrideConfig {
    nodeOverrides: INodeOverrides
    variableOverrides: IVariableOverride[]
    apiOverrideStatus: boolean
}

/**
 * @param apiConfigText chat_flow.apiConfig as stored (a JSON string). Throws on invalid JSON.
 */
export const resolveAPIOverrideConfig = (apiConfigText?: string | null): IAPIOverrideConfig => {
    const overrideConfig = (apiConfigText ? JSON.parse(apiConfigText) : {})?.overrideConfig
    const apiOverrideStatus = overrideConfig?.status ? overrideConfig.status : false

    if (!apiOverrideStatus && isOverrideSecurityDisabled()) {
        return { nodeOverrides: UNGATED_NODE_OVERRIDES, variableOverrides: UNGATED_VARIABLE_OVERRIDES, apiOverrideStatus: true }
    }

    // With the override status off nothing is overridable. The allow-lists saved in the apiConfig are not
    // handed out, so a caller that forgets to check the status still gets a closed gate.
    if (!apiOverrideStatus) return { nodeOverrides: {}, variableOverrides: [], apiOverrideStatus: false }

    return {
        nodeOverrides: overrideConfig.nodes ? overrideConfig.nodes : {},
        variableOverrides: overrideConfig.variables ? overrideConfig.variables : [],
        apiOverrideStatus
    }
}

/**
 * @param nodeLabel the allow-list is keyed by the node label (data.label), not by the node id
 */
export const isNodeParameterOverridable = (nodeOverrides: INodeOverrides, nodeLabel: string, paramName: string): boolean => {
    if (nodeOverrides === UNGATED_NODE_OVERRIDES) return true
    const parameter = nodeOverrides[nodeLabel]?.find((param) => param.name === paramName)
    return parameter?.enabled ?? false
}

export const isVariableOverridable = (variableOverrides: ICommonObject[], variableName: string): boolean => {
    if (variableOverrides === UNGATED_VARIABLE_OVERRIDES) return true
    return variableOverrides.find((variable) => variable.name === variableName)?.enabled ?? false
}

/**
 * The text a node parameter ends up with for this request: the overrideConfig value when the chatflow
 * accepts that override for the node (plain value, or keyed by node id), otherwise the value saved in the node.
 */
export const getNodeTextInputAfterOverride = (
    nodeData: { id: string; label: string; inputs?: ICommonObject } | undefined,
    paramName: string,
    overrideConfig: ICommonObject | undefined,
    apiOverrideStatus: boolean,
    nodeOverrides: INodeOverrides
): string | undefined => {
    if (!nodeData) return undefined

    const asText = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
    const saved = asText(nodeData.inputs?.[paramName])
    if (!apiOverrideStatus || !isNodeParameterOverridable(nodeOverrides, nodeData.label, paramName)) return saved

    const requested = overrideConfig?.[paramName]
    const isKeyedByNodeId = requested && typeof requested === 'object' && !Array.isArray(requested)
    return asText(isKeyedByNodeId ? requested[nodeData.id] : requested) ?? saved
}

/**
 * The vars of an overrideConfig the chatflow accepts. Anything that is not a plain object yields no vars.
 */
export const filterOverridableVars = (vars: unknown, variableOverrides: ICommonObject[]): ICommonObject => {
    if (!vars || typeof vars !== 'object' || Array.isArray(vars)) return {}
    return Object.fromEntries(Object.entries(vars).filter(([variableName]) => isVariableOverridable(variableOverrides, variableName)))
}

/**
 * The vars a chatflow lets a request reach `{{$vars.name}}` with, or undefined when it overrides none.
 */
export const getOverridableVars = (
    overrideConfig: ICommonObject | undefined,
    apiOverrideStatus: boolean,
    variableOverrides: ICommonObject[]
): ICommonObject | undefined => {
    if (!apiOverrideStatus || !overrideConfig?.vars) return undefined
    const vars = filterOverridableVars(overrideConfig.vars, variableOverrides)
    return Object.keys(vars).length ? vars : undefined
}

/**
 * The request vars the override step leaves in `inputs.vars` of each node, already filtered by the gate
 * (the same object the sandbox reads `$vars` from). Undefined when the request overrides none.
 */
export const getRequestVars = (inputs: ICommonObject | undefined): ICommonObject | undefined => {
    const vars = inputs?.vars
    return vars && typeof vars === 'object' && !Array.isArray(vars) ? vars : undefined
}

const VAR_PLACEHOLDER = /\{\{([^{}]+)\}\}/g

const varToText = (value: unknown): string => {
    if (value === null || value === undefined) return ''
    if (typeof value === 'object') return JSON.stringify(value)
    return String(value)
}

/**
 * Xmacna prompts reference request vars as `{{name}}` (no `$vars.` prefix), e.g. `{{customPrompt}}` and
 * `{{extraPrompt}}` in the system prompt of the bots. Replaces every occurrence, in every string input
 * of the node, with the var of that exact name. Placeholders without a matching var are left alone.
 *
 * `vars` must already be filtered by the override gate. The text is scanned once, so a var value is
 * inserted literally: neither `$&`-style patterns nor placeholders inside it are expanded here.
 *
 * Must run after the node inputs had their {{variables}} resolved, never before: request vars are
 * caller-controlled data, and text inserted earlier would be resolved as if the chatflow author had
 * written it ({{$vars.x}}, {{$flow.x}}, {{node.data.instance}}).
 */
export const replaceVarPlaceholders = (inputs: ICommonObject, vars: ICommonObject | undefined): void => {
    if (!vars || !Object.keys(vars).length) return

    for (const inputName of Object.keys(inputs)) {
        const inputValue = inputs[inputName]
        if (typeof inputValue !== 'string') continue

        inputs[inputName] = inputValue.replace(VAR_PLACEHOLDER, (placeholder: string, variableName: string) =>
            Object.prototype.hasOwnProperty.call(vars, variableName) ? varToText(vars[variableName]) : placeholder
        )
    }
}
