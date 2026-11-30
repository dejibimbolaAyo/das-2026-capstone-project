import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainError } from '../src/domain/errors.js';
import { createStore, createEvent, addTier, publishEvent, listEventSummaries, bookTickets } from '../src/domain/inventory.js';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';
import { mergeSort } from '../src/domain/sorting.js';

const code = (fn, expected) => assert.throws(fn, (e) => e instanceof DomainError && e.code === expected);
function fixture() {
  const store = createStore();
  const mk = (title, city, venue, startsAt, price, capacity = 3, publish = true) => {
    const e = createEvent(store, { title, city, venue, startsAt, organizerId: 'org' });
    if (price !== null) addTier(store, e.id, { name: 'General', priceCents: price, capacity });
    if (publish && price !== null) publishEvent(store, e.id);
    return e;
  };
  const lagos = mk('Lagos Tech Meetup', 'Lagos', 'Main Hall', '2026-12-05T17:00:00Z', 500000);
  const abuja = mk('Abuja Jazz Night', 'Abuja', 'Jazz Hall', '2026-12-06T18:00:00Z', 250000);
  const free = mk('Free Food Fair', 'Lagos', 'Park', '2026-12-05T10:00:00Z', 0);
  const noTier = mk('No tiers', 'Ibadan', 'Venue', '2026-12-07T10:00:00Z', null, 0, false);
  const draft = mk('Draft Event', 'Lagos', 'Venue', '2026-12-08T10:00:00Z', 100, 2, false);
  return { store, lagos, abuja, free, noTier, draft, list: listEventSummaries(store) };
}

describe('Build 2 acceptance criteria', () => {
  it('S02: creates events as drafts with ids and valid date; drafts are not public', () => {
    const s = createStore(); const e = createEvent(s, { title:'Title', city:'City', venue:'Venue', startsAt:'2026-12-05', organizerId:'o' });
    assert.ok(e.id); assert.equal(e.status, 'draft'); assert.deepEqual(listEventSummaries(s), []);
  });
  it('S02: missing title/city or invalid date VALIDATION and nothing saved', () => {
    const s = createStore();
    for (const input of [{title:'',city:'x',startsAt:'2026-12-05'}, {title:'x',city:' ',startsAt:'2026-12-05'}, {title:'x',city:'x',startsAt:'bad'}]) code(()=>createEvent(s,input),'VALIDATION');
    assert.equal(s.events.size, 0);
  });
  it('S03: tier records price/capacity, zero sold and seats left', () => {
    const s=createStore(); const e=createEvent(s,{title:'x',city:'x',startsAt:'2026-12-05'}); const t=addTier(s,e.id,{name:'General',priceCents:500000,capacity:100});
    assert.equal(t.sold,0); assert.equal(t.capacity-t.sold,100);
  });
  it('S03: fractional price and capacity below one VALIDATION', () => {
    const s=createStore(); const e=createEvent(s,{title:'x',city:'x',startsAt:'2026-12-05'});
    code(()=>addTier(s,e.id,{name:'x',priceCents:1.2,capacity:2}),'VALIDATION'); code(()=>addTier(s,e.id,{name:'x',priceCents:1,capacity:0}),'VALIDATION');
  });
  it('S03: unknown event id NOT_FOUND', () => { const s=createStore(); code(()=>addTier(s,'missing',{name:'x',priceCents:1,capacity:1}),'NOT_FOUND'); });
  it('S04: publishing requires tiers, then published events appear publicly', () => {
    const s=createStore(); const e=createEvent(s,{title:'x',city:'x',startsAt:'2026-12-05'}); code(()=>publishEvent(s,e.id),'INVALID_STATE');
    addTier(s,e.id,{name:'GA',priceCents:10,capacity:1}); publishEvent(s,e.id); assert.equal(listEventSummaries(s).length,1);
  });
  it('S04: draft remains hidden by default but is included when requested', () => {
    const {store,draft} = fixture(); assert.ok(!listEventSummaries(store).some(x=>x.id===draft.id)); assert.ok(listEventSummaries(store,{publishedOnly:false}).some(x=>x.id===draft.id));
  });
  it('S04: publishing changes status to published', () => { const s=createStore(); const e=createEvent(s,{title:'x',city:'x',startsAt:'2026-12-05'}); addTier(s,e.id,{name:'GA',priceCents:1,capacity:1}); assert.equal(publishEvent(s,e.id).status,'published'); });
  it('S05: searches title or venue case-insensitively', () => { const {list}=fixture(); assert.deepEqual(filterEvents(list,{q:'JAZZ'}).map(x=>x.title),['Abuja Jazz Night']); assert.deepEqual(filterEvents(list,{q:'park'}).map(x=>x.title),['Free Food Fair']); });
  it('S05: exact city ignoring case', () => { const {list}=fixture(); assert.deepEqual(filterEvents(list,{city:'lagos'}).map(x=>x.title).sort(),['Free Food Fair','Lagos Tech Meetup']); });
  it('S05: date bounds inclusive and date-only upper bound includes day', () => { const {list}=fixture(); assert.equal(filterEvents(list,{from:'2026-12-05',to:'2026-12-05'}).length,2); });
  it('S05: price filtering uses cheapest tier, omits tierless events; price sort', () => { const {list}=fixture(); const filtered=filterEvents(list,{maxPriceCents:250000}); assert.ok(filtered.every(x=>x.minPriceCents!==null && x.minPriceCents<=250000)); assert.deepEqual(sortEvents(filtered,'price').map(x=>x.title),['Free Food Fair','Abuja Jazz Night']); });
  it('S05: availability filtering removes sold-out events', () => { const {store,lagos,list}=fixture(); const tier=[...store.tiers.values()].find(t=>t.eventId===lagos.id); bookTickets(store,tier.id,'a',3); assert.ok(!filterEvents(listEventSummaries(store),{onlyAvailable:true}).some(x=>x.id===lagos.id)); });
  it('S05: date and whole-cent errors, unknown sorting VALIDATION', () => { const {list}=fixture(); code(()=>filterEvents(list,{from:'2026-02-30'}),'VALIDATION'); code(()=>filterEvents(list,{maxPriceCents:2.5}),'VALIDATION'); code(()=>sortEvents(list,'wat'),'VALIDATION'); });
  it('S05: all filtering/sorting preserves original list; handles empty list', () => { const {list}=fixture(); const before=list.slice(); filterEvents(list,{city:'lagos'}); sortEvents(list,'price'); assert.deepEqual(list,before); assert.deepEqual(filterEvents([],{}),[]); assert.deepEqual(sortEvents([],'date'),[]); assert.deepEqual(searchEvents([],{},'price'),[]); });
  it('S05: sort tie-breaking by title then id and date/price/availability order', () => { const data=[{id:'2',title:'Z',startsAt:'2026-12-05',minPriceCents:5,seatsLeft:2},{id:'1',title:'A',startsAt:'2026-12-05',minPriceCents:5,seatsLeft:2}]; assert.deepEqual(sortEvents(data,'date').map(x=>x.id),['1','2']); assert.deepEqual(sortEvents(data,'price').map(x=>x.id),['1','2']); assert.deepEqual(sortEvents(data,'availability').map(x=>x.id),['1','2']); });
  it('S06: books requested quantity, whole-cent total and decrements seats', () => { const {store,lagos}=fixture(); const t=[...store.tiers.values()].find(x=>x.eventId===lagos.id); const b=bookTickets(store,t.id,'u',2); assert.equal(b.amountCents,1000000); assert.equal(b.status,'pending'); assert.equal(t.capacity-t.sold,1); });
  it('S06: oversubscription SOLD_OUT and no change', () => { const {store,lagos}=fixture(); const t=[...store.tiers.values()].find(x=>x.eventId===lagos.id); bookTickets(store,t.id,'u',2); const sold=t.sold; code(()=>bookTickets(store,t.id,'v',2),'SOLD_OUT'); assert.equal(t.sold,sold); });
  it('S06: all invalid quantities VALIDATION', () => { const {store,lagos}=fixture(); const t=[...store.tiers.values()].find(x=>x.eventId===lagos.id); for(const q of [0,-1,1.5,11]) code(()=>bookTickets(store,t.id,'u',q),'VALIDATION'); });
  it('sort stability and fresh-array property', () => { const a=[{k:1,n:'first'},{k:0,n:'zero'},{k:1,n:'second'}]; const out=mergeSort(a,(x,y)=>x.k-y.k); assert.notEqual(out,a); assert.deepEqual(out.map(x=>x.n),['zero','first','second']); assert.deepEqual(a.map(x=>x.n),['first','zero','second']); });
});
