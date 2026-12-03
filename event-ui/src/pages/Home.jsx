import { useState } from 'react';
import EventCard from '../components/EventCard.jsx';
import { useEvents } from '../hooks/useEvents.js';

const CITIES = ['Lagos', 'Abuja', 'Ibadan', 'Port Harcourt'];

function Results({ events, total, status, error, hasMore, loadMore, loadingMore, loadMoreError }) {
  if (status === 'loading') {
    return (
      <div>
        <p role="status" className="mb-5 text-sm text-slate-500">Finding events for you…</p>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 animate-pulse rounded-3xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        Could not load events. {error}
      </div>
    );
  }

  if (status === 'empty') {
    return (
      <div role="status" className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <div className="text-4xl">⌕</div>
        <h3 className="mt-4 text-xl font-extrabold text-slate-900">No events found</h3>
        <p className="mt-2 text-sm text-slate-500">Try another search or clear one of your filters.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <p role="status" className="text-sm text-slate-500">
          Showing <strong className="text-slate-900">{events.length.toLocaleString()}</strong> of {total.toLocaleString()} events
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {events.map((event) => <EventCard key={event.id} event={event} />)}
      </div>

      {loadMoreError && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          Could not load more events. {loadMoreError}
        </p>
      )}

      {hasMore && (
        <div className="mt-10 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="rounded-full border border-slate-300 bg-white px-7 py-3 text-sm font-bold text-slate-800 transition hover:border-slate-950 hover:bg-slate-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMore ? 'Loading…' : 'Load more events'}
          </button>
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [sort, setSort] = useState('date');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const list = useEvents({ q, city, onlyAvailable, sort });

  const fieldClass = 'h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-800 outline-none transition focus:border-orange-400 focus:ring-4 focus:ring-orange-100';

  return (
    <>
      <section className="relative overflow-hidden bg-[#111c31]">
        <div className="pointer-events-none absolute -right-24 -top-32 h-96 w-96 rounded-full bg-orange-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 left-1/3 h-96 w-96 rounded-full bg-blue-500/10 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-5 pb-16 pt-16 sm:pb-20 sm:pt-24 lg:px-8">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] text-orange-300">
              <span className="h-2 w-2 rounded-full bg-orange-400" />
              Experiences worth showing up for
            </p>
            <h1 className="mt-7 text-4xl font-black leading-[1.08] tracking-tight text-white sm:text-6xl">
              Find your next
              <span className="block text-orange-400">great experience.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-300 sm:text-lg">
              Discover events, connect with people and book your place at the moments that matter.
            </p>
          </div>

          <div className="mt-10 grid max-w-4xl gap-3 rounded-2xl border border-white/10 bg-white p-3 shadow-2xl shadow-black/20 md:grid-cols-[1.5fr_1fr_auto]">
            <label className="flex min-w-0 flex-col justify-center px-3 py-1">
              <span className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">What are you looking for?</span>
              <input
                type="search"
                aria-label="Search events"
                placeholder="Search events, venues, experiences…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="w-full border-0 bg-transparent p-0 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 focus:ring-0"
              />
            </label>
            <label className="flex flex-col justify-center border-t border-slate-100 px-3 py-2 md:border-l md:border-t-0">
              <span className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">Location</span>
              <select aria-label="Filter by city" value={city} onChange={(e) => setCity(e.target.value)} className="w-full border-0 bg-transparent p-0 text-sm font-semibold text-slate-800 outline-none focus:ring-0">
                <option value="">All cities</option>
                {CITIES.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <button
              type="button"
              onClick={() => document.getElementById('event-list')?.scrollIntoView({ behavior: 'smooth' })}
              className="rounded-xl bg-orange-500 px-7 py-3 text-sm font-extrabold text-white transition hover:bg-orange-600"
            >
              Explore events <span aria-hidden="true">→</span>
            </button>
          </div>

          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-slate-400">
            <span>Discover events across cities</span>
            <span>•</span>
            <span>Choose your tickets</span>
            <span>•</span>
            <span>Book with confidence</span>
          </div>
        </div>
      </section>

      <section id="event-list" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-orange-500">The event calendar</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">Upcoming events</h2>
            <p className="mt-2 text-sm text-slate-500">Find something exciting happening near you.</p>
          </div>

          <label className="flex items-center gap-3 text-sm font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-orange-500"
            />
            Only show available events
          </label>
        </div>

        <div className="mb-7 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-50 text-orange-600">☷</span>
            Refine your search
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-500">
            <span className="font-semibold">Sort by</span>
            <select
              aria-label="Sort events"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-10 min-w-36 rounded-lg border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-800 outline-none focus:border-orange-400"
            >
              <option value="date">Date</option>
              <option value="price">Price</option>
              <option value="availability">Availability</option>
            </select>
          </label>
        </div>

        <Results {...list} />
      </section>
    </>
  );
}
