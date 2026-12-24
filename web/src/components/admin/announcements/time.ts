// The present moment as the contract writes times. (The server takes any passed one as "end it now".)
export const rfc3339Now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
