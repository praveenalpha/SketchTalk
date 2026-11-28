import { ApiError } from '../errors.js';

export function validationError(detail: string): ApiError {
  return new ApiError(422, 'validation_failed', 'Validation failed', detail);
}

/** Trims and validates a user-supplied project title. */
export function validateProjectTitle(value: unknown): string {
  if (typeof value !== 'string') throw validationError('Title must be text.');
  const title = value.trim();
  if (!title) throw validationError('Title must not be empty.');
  if (Array.from(title).length > 120) {
    throw validationError('Title must be at most 120 characters.');
  }
  if (/[\u0000-\u001F\u007F-\u009F]/u.test(title)) {
    throw validationError('Title must not contain control characters.');
  }
  return title;
}
