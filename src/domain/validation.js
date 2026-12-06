// Build 4: input checks shared by the domain and the services.
// (They used to live privately inside inventory.js; now both layers share one copy.)

import { DomainError } from './errors.js';

export function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  return value.trim();
}

export function requireWholeNumber(value, field, min) {
  if (!Number.isInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

export function requireQuantity(value, max) {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new DomainError('VALIDATION', `quantity must be between 1 and ${max}`);
  }
  return value;
}

// Accepts an ISO date string and returns it in one standard form.
export function requireIsoDate(value, field) {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(time)) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return new Date(time).toISOString();
}