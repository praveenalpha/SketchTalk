export const artworkRoles = Object.freeze(['background', 'prop', 'notice', 'reach', 'hold', 'react']);
export const artworkBeats = Object.freeze(['notice', 'reach', 'lift', 'react']);
export const artworkSetIdPattern = /^art_[A-Za-z0-9_-]{16}$/u;
export const artworkChecksumPattern = /^[a-f0-9]{64}$/u;
export const maxArtworkBytes = 6_000_000;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function point(value, width, height) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isSafeInteger)
    || value[0] < 0 || value[0] >= width || value[1] < 0 || value[1] >= height) {
    throw new Error('Artwork anchor is outside the image.');
  }
  return [value[0], value[1]];
}

export function parseArtworkManifest(input) {
  if (!isRecord(input) || Object.keys(input).length !== artworkRoles.length) throw new Error('Artwork manifest is incomplete.');
  return Object.fromEntries(artworkRoles.map((role) => {
    const file = input[role];
    if (!isRecord(file) || typeof file.checksum !== 'string' || !artworkChecksumPattern.test(file.checksum)
      || !Number.isSafeInteger(file.width) || file.width < 8 || file.width > 1920
      || !Number.isSafeInteger(file.height) || file.height < 8 || file.height > 1080
      || !Number.isSafeInteger(file.byteSize) || file.byteSize < 33 || file.byteSize > maxArtworkBytes) {
      throw new Error('Artwork image metadata is invalid.');
    }
    const { width, height, checksum, byteSize } = file;
    const origin = point(file.origin, width, height);
    const grip = role === 'reach' || role === 'hold' || role === 'react' ? point(file.grip, width, height) : null;
    return [role, { checksum, byteSize, width, height, origin, grip }];
  }));
}

export function artworkObjectKey(uid, projectId, setId, role) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(uid) || !/^prj_[A-Za-z0-9_-]{16}$/u.test(projectId)
    || !artworkSetIdPattern.test(setId) || !artworkRoles.includes(role)) throw new Error('Artwork identifiers are invalid.');
  return `private/${uid}/${projectId}/artwork/${setId}/${role}.png`;
}
