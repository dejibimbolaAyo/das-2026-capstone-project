import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import Checkout from '../components/Checkout.jsx';
import TicketForm from '../components/TicketForm.jsx';
import { useEvent } from '../hooks/useEvent.js';
import { formatDate } from '../lib/format.js';

export default function EventPage() {
  const { id } = useParams();
  const { event, status } = useEvent(id);
  const [booking, setBooking] = useState(null);

  if (status === 'loading') {
    return <p role="status" className="p-8 text-slate-500">Loading event…</p>;
  }

  if (status === 'notfound') {
    return <p role="alert" className="m-8 rounded-xl bg-amber-50 p-5 text-amber-800">That event does not exist.</p>;
  }

  if (status === 'error') {
    return <p role="alert" className="m-8 rounded-xl bg-red-50 p-5 text-red-700">Could not load this event. Please try again.</p>;
  }

  return (
    <section className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
      <RouterLink to="/" className="inline-flex rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 transition hover:border-orange-400 hover:text-orange-600">
        ← All events
      </RouterLink>

      <div className="mt-8 overflow-hidden rounded-3xl bg-[#111c31] p-7 text-white sm:p-10">
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-orange-300">{event.city}</p>
        <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-5xl">{event.title}</h1>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
          <span>{event.venue}</span>
          <span>{formatDate(event.startsAt)}</span>
        </div>
      </div>

      <div className="mt-8">
        {booking ? (
          <Checkout booking={booking} event={event} onRestart={() => setBooking(null)} />
        ) : (
          <TicketForm event={event} onBooked={setBooking} />
        )}
      </div>
    </section>
  );
}
