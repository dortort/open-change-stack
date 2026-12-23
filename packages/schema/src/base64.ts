const CHUNK = 0x8000;

export function bytesToBase64(b: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < b.length; i += CHUNK) {
    const slice = b.subarray(i, i + CHUNK);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[ \t\n\r\f\v]/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
