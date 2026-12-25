export const maxRecordingBytes = 256 * 1024 * 1024;
export const recordingTypes = ["audio/webm", "audio/ogg", "audio/mp4"];

export function recordingType(bytes: Uint8Array) {
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  if (tag === "\x1a\x45\xdf\xa3") return "audio/webm";
  if (tag === "OggS") return "audio/ogg";
  if (String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp")
    return "audio/mp4";
  return null;
}

export async function recordingBlob(file: Blob) {
  if (!file.size) throw Error("This file is empty. Choose another recording.");
  if (file.size > maxRecordingBytes)
    throw Error("Choose a recording up to 256 MB.");
  const type = recordingType(
    new Uint8Array(await file.slice(0, 16).arrayBuffer()),
  );
  if (!type) throw Error("Choose an M4A, WebM or Ogg audio file.");
  // File pickers may report WebM audio as video or omit the MIME type.
  return file.slice(0, file.size, type);
}
