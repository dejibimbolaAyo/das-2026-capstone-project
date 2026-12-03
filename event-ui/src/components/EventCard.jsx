import { Link as RouterLink } from 'react-router-dom';
import { formatDate, formatMoney } from '../lib/format.js';

export default function EventCard({ event }) {
  const tiers = Array.isArray(event.tiers) ? event.tiers : [];
  const seatsLeft = event.seatsLeft ?? tiers.reduce((sum, tier) => sum + (tier.seatsLeft ?? 0), 0);
  const tierPrices = tiers.map((tier) => tier.priceCents).filter(Number.isFinite);
  const fromCents = event.minPriceCents ?? (tierPrices.length ? Math.min(...tierPrices) : null);
  const soldOut = seatsLeft === 0;

  return (
    <article className="group overflow-hidden rounded-3xl border border-slate-200 bg-white transition duration-300 hover:-translate-y-1 hover:border-orange-200 hover:shadow-xl hover:shadow-slate-200/70">
      <div className="relative flex h-36 items-end overflow-hidden bg-gradient-to-br from-[#182640] via-[#263b5c] to-[#e66b37] p-5">
        <div className="absolute -right-5 -top-12 h-40 w-40 rounded-full border-[22px] border-white/10" />
        <div className="absolute right-16 top-8 h-16 w-16 rounded-full bg-orange-300/20 blur-xl" />
        <span className="relative rounded-full border border-white/20 bg-black/15 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-white">
          Group 71 events
        </span>
        {soldOut && (
          <span className="absolute right-4 top-4 rounded-full bg-red-500 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
            Sold out
          </span>
        )}
      </div>

      <div className="p-5">
        <p className="text-xs font-bold uppercase tracking-wider text-orange-500">
          {event.city || 'Location to be announced'}
        </p>
        <h3 className="mt-2 line-clamp-2 min-h-14 text-xl font-extrabold leading-snug text-slate-950 transition group-hover:text-orange-600">
          {event.title}
        </h3>

        <div className="mt-4 space-y-2 text-sm text-slate-500">
          <p className="flex items-center gap-2">
            <span className="text-orange-500">◷</span>
            {event.startsAt ? formatDate(event.startsAt) : 'Date to be announced'}
          </p>
          <p className="flex items-center gap-2">
            <span className="text-orange-500">⌖</span>
            <span className="line-clamp-1">{event.venue || event.city || 'Venue to be announced'}</span>
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tickets from</p>
            <p className="mt-1 text-lg font-black text-slate-950">
              {fromCents === null ? 'Price unavailable' : formatMoney(fromCents)}
            </p>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${soldOut ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
            {soldOut ? 'Sold out' : `${seatsLeft} left`}
          </span>
        </div>

        <RouterLink
          to={`/events/${event.id}`}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-3 text-sm font-extrabold text-white transition hover:bg-orange-500"
        >
          View event <span aria-hidden="true">→</span>
        </RouterLink>
      </div>
    </article>
  );
}
