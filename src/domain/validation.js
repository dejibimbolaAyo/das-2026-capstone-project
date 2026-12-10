// Input rules shared by the Build 1 in-memory store and the Build 4 services.
// Pure functions: they return a clean value or throw a DomainError.

import { DomainError } from './errors.js';

export const MAX_TICKETS_PER_BOOKING = 10;

// How long the free-text fields of an event may be.
export const MAX_LENGTHS = { title: 120, city: 80, venue: 120, name: 60 };

export function requireText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${field} is required`);
  }
  const text = value.trim();
  if (maxLength !== undefined && text.length > maxLength) {
    throw new DomainError('VALIDATION', `${field} must be at most ${maxLength} characters`);
  }
  return text;
}

// An optional text field (like venue): empty is fine, too long is not.
export function optionalText(value, field, maxLength) {
  const text = value === undefined || value === null ? '' : String(value).trim();
  if (text.length > maxLength) {
    throw new DomainError('VALIDATION', `${field} must be at most ${maxLength} characters`);
  }
  return text;
}

export function requireWholeNumber(value, field, min) {
  if (!Number.isInteger(value) || value < min) {
    throw new DomainError('VALIDATION', `${field} must be a whole number of at least ${min}`);
  }
  return value;
}

export function requireDate(value, field) {
  const date = new Date(value);
  if (value === undefined || value === null || Number.isNaN(date.getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return date.toISOString();
}

// A start date that has not happened yet, judged by the clock the caller passes in.
export function requireFutureDate(value, field, now) {
  const iso = requireDate(value, field);
  if (new Date(iso).getTime() <= now.getTime()) {
    throw new DomainError('VALIDATION', `${field} must be in the future`);
  }
  return iso;
}

// True once the event's start time has been reached.
export function hasStarted(event, now) {
  return new Date(event.startsAt).getTime() <= now.getTime();
}

export function requireQuantity(quantity) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
    throw new DomainError('VALIDATION', `quantity must be between 1 and ${MAX_TICKETS_PER_BOOKING}`);
  }
  return quantity;
}

export function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

// The SOLD_OUT error, with a message that says how many seats are left.
export function soldOutError(tier) {
  const left = seatsLeft(tier);
  const message = left <= 0 ? `${tier.name} is sold out` : `Only ${left} ticket(s) left in ${tier.name}`;
  return new DomainError('SOLD_OUT', message, { seatsLeft: Math.max(left, 0) });
}

export function assertSeatsAvailable(tier, quantity) {
  if (seatsLeft(tier) < quantity) throw soldOutError(tier);
}
