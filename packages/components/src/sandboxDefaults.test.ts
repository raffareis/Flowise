import { executeJavaScriptCode } from './utils'

/**
 * Xmacna: production chatflows call require('moment') in Custom Function / Custom Tool code and run without
 * TOOL_FUNCTION_EXTERNAL_DEP. The image in production (e9f9a82b5) allows moment by default; upstream 3.1.x
 * removed it from the defaults together with the database and browser drivers.
 */
describe('NodeVM sandbox defaults (Xmacna)', () => {
    const env = { ...process.env }

    beforeEach(() => {
        delete process.env.ALLOW_BUILTIN_DEP
        delete process.env.TOOL_FUNCTION_EXTERNAL_DEP
        delete process.env.E2B_APIKEY
    })

    afterEach(() => {
        process.env = { ...env }
    })

    it("allows require('moment') without any extra env", async () => {
        const code = `const moment = require('moment'); return moment('2026-12-09T22:00:00Z').utc().format('DD/MM/YYYY HH:mm')`

        const result = await executeJavaScriptCode(code, {}, { timeout: 10000 })

        expect(result).toBe('09/12/2026 22:00')
    }, 15000)

    it.each(['pg', 'typeorm', 'puppeteer'])(
        "still denies require('%s'), which upstream removed for security",
        async (pkg) => {
            await expect(executeJavaScriptCode(`const m = require('${pkg}'); return 'loaded'`, {}, { timeout: 10000 })).rejects.toThrow()
        },
        15000
    )
})
