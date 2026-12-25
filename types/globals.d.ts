// The mod environment has these; TypeScript lists them only in its `esnext` library.
interface Uint8ArrayConstructor {
  fromBase64(base64: string): Uint8Array<ArrayBuffer>
}
interface Uint8Array {
  toBase64(): string
}
