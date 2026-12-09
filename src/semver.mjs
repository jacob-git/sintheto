const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const numericIdPattern = /^\d+$/;

export function parseSemver(version) {
  if (typeof version !== 'string') return null;
  const match = semverPattern.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
    raw: version.trim()
  };
}

function comparePrerelease(aParts, bParts) {
  if (!aParts.length && !bParts.length) return 0;
  if (!aParts.length) return 1;
  if (!bParts.length) return -1;
  const limit = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < limit; i++) {
    const aPart = aParts[i];
    const bPart = bParts[i];
    if (aPart === bPart) continue;
    const aNum = numericIdPattern.test(aPart);
    const bNum = numericIdPattern.test(bPart);
    if (aNum && bNum) return Number(aPart) - Number(bPart);
    if (aNum !== bNum) return aNum ? -1 : 1;
    return aPart < bPart ? -1 : 1;
  }
  return aParts.length - bParts.length;
}

export function compareSemver(a, b) {
  const left = typeof a === 'string' ? parseSemver(a) : a;
  const right = typeof b === 'string' ? parseSemver(b) : b;
  if (!left || !right) {
    throw new TypeError('Invalid semantic version: ' + String(!left ? a : b));
  }
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;
  return comparePrerelease(left.prerelease, right.prerelease);
}

export function isSemverCompatible(pinned, actual) {
  const expected = typeof pinned === 'string' ? parseSemver(pinned) : pinned;
  const candidate = typeof actual === 'string' ? parseSemver(actual) : actual;
  if (!expected || !candidate) return false;
  if (compareSemver(candidate, expected) < 0) return false;
  if (expected.major >= 1) return candidate.major === expected.major;
  return candidate.major === 0 && candidate.minor === expected.minor;
}

export function describeIncompatibility(label, pinned, actual) {
  const expected = typeof pinned === 'string' ? parseSemver(pinned) : pinned;
  const candidate = typeof actual === 'string' ? parseSemver(actual) : actual;
  if (!expected || !candidate) {
    return label + ' version cannot be compared (' + String(pinned) + ' vs ' + String(actual) + ').';
  }
  if (compareSemver(candidate, expected) < 0) {
    return label + ' version ' + candidate.raw + ' is older than pinned version ' + expected.raw + ' (downgrade not allowed).';
  }
  if (expected.major >= 1 && candidate.major !== expected.major) {
    return label + ' major version ' + candidate.raw + ' is incompatible with pinned ' + expected.raw + '.';
  }
  return label + ' version ' + candidate.raw + ' changes 0.x minor line from pinned ' + expected.raw + '.';
}
