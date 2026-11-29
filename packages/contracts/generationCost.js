const microsPerUsd = 1_000_000;

export function usdAmountToMicros(value) {
  const text = typeof value === 'string' ? value.trim() : String(value);
  if (!/^\d+(?:\.\d{1,6})?$/u.test(text)) {
    throw new RangeError('A positive USD amount with at most six decimal places is required.');
  }
  const amount = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  const micros = Math.round(amount * microsPerUsd);
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(micros) || micros < 1) {
    throw new RangeError('A positive USD amount with at most six decimal places is required.');
  }
  return micros;
}

export function estimateTtsCostMicros(characterCount, costMicrosPerThousandCharacters) {
  if (!Number.isSafeInteger(characterCount) || characterCount < 0
    || !Number.isSafeInteger(costMicrosPerThousandCharacters) || costMicrosPerThousandCharacters < 0) {
    throw new RangeError('TTS cost inputs are invalid.');
  }
  const estimate = Math.ceil(characterCount * costMicrosPerThousandCharacters / 1000);
  if (!Number.isSafeInteger(estimate)) throw new RangeError('TTS cost estimate is too large.');
  return estimate;
}

export function microsToUsd(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Cost micros are invalid.');
  return value / microsPerUsd;
}
