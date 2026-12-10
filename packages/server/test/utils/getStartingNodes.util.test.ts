import fs from 'fs'
import path from 'path'
import vm from 'vm'
import ts from 'typescript'

type Graph = Record<string, string[]>
type StartingNodes = { startingNodeIds: string[]; depthQueue: Record<string, number> }

// Keep this pure graph test independent of the server/database bootstrap.
// Execute the actual function initializer, with only its TS types removed.
const source = ts.createSourceFile(
    'utils.ts',
    fs.readFileSync(path.resolve(__dirname, '../../src/utils/index.ts'), 'utf8'),
    ts.ScriptTarget.Latest,
    true
)
let initializer: ts.Expression | undefined
for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
        if (declaration.name.getText(source) === 'getStartingNodes') initializer = declaration.initializer
    }
}
if (!initializer) throw new Error('getStartingNodes initializer not found')
const script = ts.transpileModule(`exports.run = ${initializer.getText(source)}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS }
}).outputText
const sandbox = { exports: {} as { run: (graph: Graph, end: string) => StartingNodes } }
vm.runInNewContext(script, sandbox)
const getStartingNodes = sandbox.exports.run

function run(graph: Graph, end: string) {
    let reads = 0
    const observed = new Proxy(graph, {
        get(target, key, receiver) {
            if (typeof key === 'string' && Object.prototype.hasOwnProperty.call(target, key)) reads++
            return Reflect.get(target, key, receiver)
        }
    })
    const result = JSON.parse(JSON.stringify(getStartingNodes(observed, end))) as StartingNodes
    return { result, reads }
}

describe('getStartingNodes on acyclic graphs', () => {
    it('does not rewalk shared ancestors when their depth has not increased', () => {
        const graph: Graph = {}
        const expectedDepths: Record<string, number> = { end: 15 }
        for (let layer = 0; layer <= 14; layer++) {
            for (const prefix of ['a', 'b']) {
                graph[prefix + layer] = layer === 0 ? [] : ['a' + (layer - 1), 'b' + (layer - 1)]
                expectedDepths[prefix + layer] = layer
            }
        }
        graph.end = ['a14', 'b14']
        const { result, reads } = run(graph, 'end')
        expect(result).toEqual({ startingNodeIds: ['a0', 'b0'], depthQueue: expectedDepths })
        // A structural bound, not a timing assertion: 31 vertices, 58 edges.
        const edges = Object.values(graph).reduce((total, neighbors) => total + neighbors.length, 0)
        expect(reads).toBeLessThanOrEqual(Object.keys(graph).length + edges)
    })

    it('preserves the depths along a simple chain', () => {
        const { result } = run({ end: ['b'], b: ['a'], a: [] }, 'end')
        expect(result).toEqual({ startingNodeIds: ['a'], depthQueue: { end: 2, b: 1, a: 0 } })
    })

    it.each([false, true])('propagates a later longer path, independent of edge order: %s', (longFirst) => {
        const graph = {
            end: longFirst ? ['long2', 'short'] : ['short', 'long2'],
            short: ['shared'],
            long2: ['long1'],
            long1: ['shared'],
            shared: ['root'],
            root: []
        }
        const { result } = run(graph, 'end')
        expect(result).toEqual({
            startingNodeIds: ['root'],
            depthQueue: { end: 4, short: 3, long2: 3, long1: 2, shared: 1, root: 0 }
        })
    })

    it('keeps the existing discovery order of starting node IDs', () => {
        const { result } = run({ end: ['right', 'left'], right: ['b', 'a'], left: ['a', 'b'], a: [], b: [] }, 'end')
        expect(result.startingNodeIds).toEqual(['b', 'a'])
        expect(result.depthQueue).toEqual({ end: 2, right: 1, left: 1, b: 0, a: 0 })
    })

    it('ignores vertices outside the ending node ancestor graph', () => {
        const { result, reads } = run({ end: ['a'], a: [], outside2: ['outside1'], outside1: [] }, 'end')
        expect(result).toEqual({ startingNodeIds: ['a'], depthQueue: { end: 1, a: 0 } })
        expect(reads).toBe(2)
    })

    it('keeps the single-node graph contract', () => {
        const { result } = run({ end: [] }, 'end')
        expect(result).toEqual({ startingNodeIds: ['end'], depthQueue: { end: 0 } })
    })
})
