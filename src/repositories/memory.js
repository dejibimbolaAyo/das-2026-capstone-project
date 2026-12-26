import { createStore } from '../domain/inventory.js';
import { Queue } from '../domain/waitlistQueue.js';
import { DomainError } from '../domain/errors.js';

export class MemoryRepository {
  constructor() {
    this.store = createStore();
    this.users = new Map();
  }

  async saveUser(user) {
    if ([...this.users.values()].some((savedUser) => savedUser.email === user.email)) {
      throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
    }
    this.users.set(user.id, user);
    return user;
  }

  async findUserByEmail(email) {
    return [...this.users.values()].find((user) => user.email === email);
  }

  async saveEvent(event) {
    this.store.events.set(event.id, event);
    return event;
  }

  async getEvent(id) {
    return this.store.events.get(id);
  }

  async listEvents() {
    return [...this.store.events.values()];
  }

  async saveTier(tier) {
    this.store.tiers.set(tier.id, tier);
    if (!this.store.waitlists.has(tier.id)) this.store.waitlists.set(tier.id, new Queue());
    return tier;
  }

  async getTier(id) {
    return this.store.tiers.get(id);
  }

  async listTiers(eventId) {
    return [...this.store.tiers.values()].filter((tier) => !eventId || tier.eventId === eventId);
  }

  async saveBooking(booking) {
    this.store.bookings.set(booking.id, booking);
    this.store.bookingsByReference.set(booking.reference, booking);
    return booking;
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const booking = await this.getBookingByReference(reference);
    if (!booking || booking.status !== expectedStatus) return false;
    booking.status = nextStatus;
    await this.saveBooking(booking);
    return true;
  }

  async checkInBooking(reference, checkedInAt) {
    const booking = await this.getBookingByReference(reference);
    if (!booking || booking.status !== 'paid' || booking.checkedInAt) return false;
    booking.checkedInAt = checkedInAt;
    return true;
  }

  async transitionBookingStatus(reference, expectedStatus, nextStatus) {
    return this.compareAndSetBookingStatus(reference, expectedStatus, nextStatus);
  }

  async releaseSeats(tierId, quantity) {
    const tier = await this.getTier(tierId);
    if (!tier || tier.sold < quantity) return false;
    tier.sold -= quantity;
    await this.saveTier(tier);
    return true;
  }

  async getBooking(id) {
    return this.store.bookings.get(id);
  }

  async getBookingByReference(reference) {
    return this.store.bookingsByReference.get(reference);
  }

  async listBookings() {
    return [...this.store.bookings.values()];
  }

  async createEvent(event) { return this.saveEvent(event); }
  async createTier(tier) { return this.saveTier(tier); }
  async createBooking(booking) { return this.saveBooking(booking); }
  async findEvent(id) { return this.getEvent(id); }
  async findTier(id) { return this.getTier(id); }
  async findBookingByReference(reference) { return this.getBookingByReference(reference); }
  async updateEvent(event) { return this.saveEvent(event); }
  async updateTier(tier) { return this.saveTier(tier); }
  async updateBooking(booking) { return this.saveBooking(booking); }
}

export function createMemoryRepository() {
  return new MemoryRepository();
}

export default MemoryRepository;
