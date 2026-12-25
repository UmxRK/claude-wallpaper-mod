/** 16×10: red grows to the right, green downwards. */
export const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAATUlEQVR4nGNkYGAQIAWxMEgyMDAwE4/gGtiIRMgaOIlBaBp4CCJMDfz4EVYNQngQLg2iOJAuHg0SqEgdwsCvQZqBQZqBQRHGkGZgkAYAxvUIpQdrB2sAAAAASUVORK5CYII='
/** 16×10, a red, a green and a blue frame of 100 ms each. */
export const GIF =
  'R0lGODlhEAAKAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAEAAKAAAIFwABCBxIsKDBgwgTKlzIsKHDhxAjHgwIACH5BAEKAAEALAAAAAAQAAoAgQD/AAAAAAAAAAAAAAgXAAEIHEiwoMGDCBMqXMiwocOHECMeDAgAIfkEAQoAAQAsAAAAABAACgCBAAD/AAAAAAAAAAAACBcAAQgcSLCgwYMIEypcyLChw4cQIx4MCAA7'
export const bytesOf = (base64: string) => Uint8Array.fromBase64(base64)
export const text = (value: string) => new TextEncoder().encode(value)
