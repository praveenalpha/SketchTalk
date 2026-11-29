/** Parse a positive USD amount into integer millionths of a dollar. */
export function usdAmountToMicros(value: string | number): number;
/** Estimate TTS spend using a per-1,000-character price expressed in USD micros. */
export function estimateTtsCostMicros(characterCount: number, costMicrosPerThousandCharacters: number): number;
/** Convert integer USD micros to a dollar value for display and ledger records. */
export function microsToUsd(value: number): number;
