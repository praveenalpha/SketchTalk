import { ApiError } from '../errors.js';
import { briefLimits, countTrimmedCodePoints } from '@sketchtalk/contracts/briefPolicy';

export function validationError(detail: string): ApiError {
  return new ApiError(422, 'validation_failed', 'Validation failed', detail);
}

/** Trims and validates a user-supplied project title. */
export function validateProjectTitle(value: unknown): string {
  if (typeof value !== 'string') throw validationError('Title must be text.');
  const title = value.trim();
  const titleCodePoints = countTrimmedCodePoints(title);
  if (titleCodePoints < briefLimits.titleMinCodePoints) throw validationError('Title must not be empty.');
  if (titleCodePoints > briefLimits.titleCodePoints) {
    throw validationError(`Title must be at most ${briefLimits.titleCodePoints} characters.`);
  }
  if (/[\u0000-\u001F\u007F-\u009F]/u.test(title)) {
    throw validationError('Title must not contain control characters.');
  }
  return title;
}
